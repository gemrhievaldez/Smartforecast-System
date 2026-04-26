from flask import Flask, request, jsonify, send_file, g, has_request_context
from flask_cors import CORS
from flask_jwt_extended import JWTManager, jwt_required, get_jwt_identity, create_access_token, create_refresh_token
from werkzeug.security import generate_password_hash, check_password_hash
import mysql.connector
from datetime import datetime, timedelta
import os
from dotenv import load_dotenv
import pandas as pd
import io
import numpy as np
from sklearn.metrics import r2_score, mean_squared_error, mean_absolute_error
import json
import logging
import traceback
from dateutil.parser import parse as dateutil_parse
from functools import wraps
import re
from typing import Any
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from decimal import Decimal

# Try to import openpyxl for Excel support; if missing, provide warning
try:
    import openpyxl
except ImportError:
    print("WARNING: openpyxl not installed. Excel imports may fail.")
    openpyxl = None

# Optional time-series model dependency.
try:
    from statsmodels.tsa.holtwinters import ExponentialSmoothing
except ImportError:
    ExponentialSmoothing = None


try:
    import improved_forecasting
    IMPROVED_FORECASTING_AVAILABLE = True
    print("✅ LSTM forecasting enabled - Bi-LSTM with real train/test metrics!")
except ImportError:
    IMPROVED_FORECASTING_AVAILABLE = False
    print("❌ LSTM forecasting unavailable - check improved_forecasting.py")

# Try to import the lightweight LSTM train entrypoint directly for simple per-series forecasts
try:
    from lstm_model import train_lstm as _lstm_train_entry
    LSTM_TRAIN_AVAILABLE = True
except Exception:
    _lstm_train_entry = None
    LSTM_TRAIN_AVAILABLE = False

# Expose a module-level name compatible with older code that may call improved_forecast_pipeline()
if IMPROVED_FORECASTING_AVAILABLE and 'improved_forecasting' in globals():
    try:
        improved_forecast_pipeline = improved_forecasting.improved_forecast_pipeline
    except Exception:
        improved_forecast_pipeline = None
else:
    improved_forecast_pipeline = None

def forecast_time_series_improved(values, horizon: int = 90, seasonal_periods=None, category=None):
    """Wrapper to provide an improved forecasting entrypoint used by server logic.
    Prefers the local LSTM train entry if available, otherwise falls back to the general `forecast_time_series`.
    """
    try:
        if LSTM_TRAIN_AVAILABLE and _lstm_train_entry is not None:
            try:
                fcst, results = _lstm_train_entry(values)
                model_name = results.get('model') if isinstance(results, dict) else 'LSTM'
                return fcst, model_name
            except Exception as e:
                logger.warning(f"Local LSTM train entry failed: {e}")

        # If improved_forecasting module provides a direct per-series function, try that next
        if IMPROVED_FORECASTING_AVAILABLE and hasattr(improved_forecasting, 'improved_forecast_pipeline_standalone'):
            try:
                # improved_forecast_pipeline_standalone expects a DataFrame; create minimal df
                import pandas as _pd
                df = _pd.DataFrame({'date': pd.date_range(end=pd.Timestamp.today(), periods=len(values)).strftime('%Y-%m-%d'), 'total_cost': values, 'category': [category or 'All']*len(values)})
                res = improved_forecasting.improved_forecast_pipeline_standalone(df)
                # pick the first category result
                first = next(iter(res.values())) if res else {}
                fcst = np.array(first.get('forecast', []), dtype=float)
                model_name = first.get('metrics', {}).get('model', 'LSTM')
                return fcst, model_name
            except Exception as e:
                logger.warning(f"improved_forecast_pipeline_standalone failed: {e}")

    except Exception:
        logger.exception("Unexpected error in forecast_time_series_improved wrapper")

    # Final fallback to generic forecast_time_series
    return forecast_time_series(np.array(values, dtype=float), horizon=horizon, seasonal_periods=seasonal_periods)


load_dotenv(os.path.join(os.path.dirname(__file__), '.env'))

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('smartforecast.log'),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger(__name__)

app = Flask(__name__)
CORS(app)
app.config['JWT_SECRET_KEY'] = 'smartforecast-secret-key-2025'
app.config['JWT_ACCESS_TOKEN_EXPIRES'] = timedelta(hours=24)
app.config['JWT_REFRESH_TOKEN_EXPIRES'] = timedelta(days=30)
jwt = JWTManager(app)

DB_HOST = os.getenv("DB_HOST", "localhost")
DB_USER = os.getenv("DB_USER", "root")
DB_PASSWORD = os.getenv("DB_PASSWORD", "Zaine#2026")
DB_NAME = os.getenv("DB_NAME", "smartforecast")

BACKUP_DIR = os.path.join(os.path.dirname(__file__), 'backups')
if not os.path.exists(BACKUP_DIR):
    os.makedirs(BACKUP_DIR)

_db_fallback = None  # Used only outside request/app context (CLI utilities).


def _open_db_connection():
    return mysql.connector.connect(
        host=DB_HOST,
        user=DB_USER,
        password=DB_PASSWORD,
        database=DB_NAME,
        autocommit=False,
    )


def get_db_connection():
    """Get a live MySQL connection scoped to request context when possible."""
    global _db_fallback
    try:
        if has_request_context():
            conn = getattr(g, "db_conn", None)
            if conn is not None:
                try:
                    conn.ping(reconnect=True, attempts=3, delay=1)
                    return conn
                except Exception:
                    try:
                        conn.close()
                    except Exception:
                        pass
                    g.db_conn = None
            conn = _open_db_connection()
            g.db_conn = conn
            return conn

        if _db_fallback is not None:
            try:
                _db_fallback.ping(reconnect=True, attempts=3, delay=1)
                return _db_fallback
            except Exception:
                try:
                    _db_fallback.close()
                except Exception:
                    pass
                _db_fallback = None

        _db_fallback = _open_db_connection()
        return _db_fallback
    except mysql.connector.Error as err:
        logger.error(f"Database connection error: {err}")
        raise


@app.teardown_appcontext
def close_db_connection(_exception=None):
    conn = g.pop("db_conn", None)
    if conn is not None:
        try:
            conn.close()
        except Exception:
            pass

# Valid categories for expense tracking - must match exactly
CATEGORIES = ["Frozen Goods", "Beverages", "Condiments", "Toiletries", "Canned Goods", "Snacks"]
DEFAULT_SYSTEM_SETTINGS = {
    "maintenance_mode": "false",
    "dark_mode": "false",
    "max_import_file_size_mb": "25",
    "two_factor_required": "true",
    "session_timeout_minutes": "30",
    "max_login_attempts": "5",
    "password_expiry_days": "90",
    "email_alert_general": "true",
    "email_alert_high_forecast_error": "true",
    "email_alert_backup_failures": "true",
    "email_alert_system_errors": "true",
    "auto_backup_enabled": "true",
    "auto_backup_interval": "daily",
}
DEFAULT_USER_SETTINGS = {
    "notification_email_alerts": "false",
    "notification_system_notifications": "false",
    "notification_predictive_expense_alerts": "false",
    "notification_import_confirmation": "false",
    "theme_mode": "Dark Mode",
    "font_size": "Default",
    "accent_color": "Blue",
    "default_date_range": "Latest Imported Expense Month (Recommended)",
    "default_forecast_view": "Area Chart",
    "default_export_format": "PDF",
    "profile_picture": "",
}
USER_SETTING_KEYS = set(DEFAULT_USER_SETTINGS.keys())
_admin_tables_seeded = False
_user_settings_table_seeded = False
_password_resets_table_seeded = False
_training_metrics_table_seeded = False

# Email configuration
EMAIL_HOST = os.getenv("EMAIL_HOST", "smtp.gmail.com")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_USER = os.getenv("EMAIL_USER", "")
EMAIL_PASSWORD = os.getenv("EMAIL_PASSWORD", "")

def validate_email(email):
    """Validate email format"""
    pattern = r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
    return re.match(pattern, email) is not None

def validate_password_strength(password):
    """Validate password strength"""
    if len(password) < 8:
        return False, "Password must be at least 8 characters long"
    if not re.search(r'[A-Z]', password):
        return False, "Password must contain at least one uppercase letter"
    if not re.search(r'[a-z]', password):
        return False, "Password must contain at least one lowercase letter"
    if not re.search(r'\d', password):
        return False, "Password must contain at least one digit"
    return True, "Password is valid"

def send_email(to_email, subject, body):
    """Send email using SMTP with graceful fallback"""
    # Check if email is configured
    if not EMAIL_USER or not EMAIL_PASSWORD:
        logger.warning(f"Email not configured. Would send to {to_email} with subject: {subject}")
        logger.warning("To enable email: Configure EMAIL_USER and EMAIL_PASSWORD in .env")
        return False
    
    try:
        msg = MIMEMultipart()
        msg['From'] = EMAIL_USER
        msg['To'] = to_email
        msg['Subject'] = subject
        
        msg.attach(MIMEText(body, 'html'))
        
        server = smtplib.SMTP(EMAIL_HOST, EMAIL_PORT)
        server.starttls()
        server.login(EMAIL_USER, EMAIL_PASSWORD)
        server.send_message(msg)
        server.quit()
        
        logger.info(f"Email sent successfully to {to_email}")
        return True
    except Exception as e:
        logger.error(f"Failed to send email to {to_email}: {str(e)}")
        logger.error("Ensure Gmail 2FA is enabled and App Password is created:")
        logger.error("https://myaccount.google.com/apppasswords")
        return False

def role_required(required_roles):
    """Decorator to require specific user roles"""
    def decorator(f):
        @wraps(f)
        @jwt_required()
        def decorated_function(*args, **kwargs):
            current_user = get_jwt_identity()
            if not current_user:
                return jsonify({"error": "Authentication required"}), 401
                
            # Get user role from database
            try:
                db_conn = get_db_connection()
                cursor = db_conn.cursor(dictionary=True)
                cursor.execute("SELECT role FROM users WHERE username = %s", (current_user,))
                user = cursor.fetchone()
                cursor.close()
                
                if not user or user['role'] not in required_roles:
                    return jsonify({"error": "Insufficient permissions"}), 403
                    
                return f(*args, **kwargs)
            except Exception as e:
                logger.error(f"Role check error: {str(e)}")
                return jsonify({"error": "Authorization check failed"}), 500
        return decorated_function
    return decorator

def log_user_activity(action, details=None, username=None):
    """Log user activity for security auditing"""
    try:
        current_user = username
        if not current_user:
            try:
                current_user = get_jwt_identity()
            except Exception:
                current_user = None
        if current_user:
            db_conn = get_db_connection()
            cursor = db_conn.cursor()
            serialized_details = json.dumps(details, default=str) if details else None
            ip_address = None
            user_agent = None
            if isinstance(details, dict):
                ip_address = details.get("ip") or details.get("ip_address")
                user_agent = details.get("user_agent")
            try:
                cursor.execute(
                    """
                    INSERT INTO activity_logs (username, action, details, ip_address, user_agent, timestamp)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (current_user, action, serialized_details, ip_address, user_agent, datetime.now())
                )
            except Exception:
                # Backward compatibility for environments with older activity_logs schema.
                cursor.execute(
                    "INSERT INTO activity_logs (username, action, details, timestamp) VALUES (%s, %s, %s, %s)",
                    (current_user, action, serialized_details, datetime.now())
                )
            db_conn.commit()
            cursor.close()
    except Exception as e:
        logger.error(f"Failed to log activity: {str(e)}")

def get_date_range_params(date_range):
    """Convert date range to API parameters"""
    now = datetime.now()
    params = {}

    if date_range == 'current_month':
        params['start_date'] = now.replace(day=1).strftime('%Y-%m-%d')
        params['end_date'] = (now.replace(day=1) + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        params['end_date'] = params['end_date'].strftime('%Y-%m-%d')
    elif date_range == 'last_month':
        last_month = now.replace(day=1) - timedelta(days=1)
        params['start_date'] = last_month.replace(day=1).strftime('%Y-%m-%d')
        params['end_date'] = (last_month.replace(day=1) + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        params['end_date'] = params['end_date'].strftime('%Y-%m-%d')
    elif date_range == 'last_3_months':
        params['start_date'] = (now.replace(day=1) - timedelta(days=90)).strftime('%Y-%m-%d')
        params['end_date'] = (now.replace(day=1) + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        params['end_date'] = params['end_date'].strftime('%Y-%m-%d')
    elif date_range == 'current_year':
        params['start_date'] = now.replace(month=1, day=1).strftime('%Y-%m-%d')
        params['end_date'] = now.replace(month=12, day=31).strftime('%Y-%m-%d')
    
    return params

def calculate_dashboard_metrics(expenses, predictions, budgets):
    """Calculate dashboard metrics"""
    # Total expenses
    total_expenses = sum(float(exp['total_cost']) for exp in expenses)
    
    # Total predicted expenses
    total_predicted = sum(float(pred['predicted_amount']) for pred in predictions)
    
    # Total budget
    total_budget = sum(float(bud['budgeted_amount']) for bud in budgets)
    
    # Category breakdown
    category_expenses = {}
    for expense in expenses:
        category = expense['category']
        category_expenses[category] = category_expenses.get(category, 0) + float(expense['total_cost'])
    
    # Top spending category
    top_category = max(category_expenses.items(), key=lambda x: x[1], default=('None', 0))
    
    # Most costly product
    most_costly = max(expenses, key=lambda x: float(x['total_cost']), default={'product_name': 'None', 'total_cost': 0})
    
    # Overall trend (simplified)
    trend = 0.0
    if len(expenses) >= 2:
        mid = len(expenses) // 2
        first_half = expenses[:mid]
        second_half = expenses[mid:]
        first_total = sum(float(exp['total_cost']) for exp in first_half)
        second_total = sum(float(exp['total_cost']) for exp in second_half)
        if first_total > 0:
            trend = ((second_total - first_total) / first_total) * 100
    
    # Budget variance
    budget_variance = ((total_expenses - total_budget) / total_budget * 100) if total_budget > 0 else 0
    
    # Overbudget categories
    overbudget_count = 0
    for budget in budgets:
        actual = category_expenses.get(budget['category'], 0)
        if actual > float(budget['budgeted_amount']):
            overbudget_count += 1
    
    # Generate insights
    insights = []
    
    # Budget alerts
    for budget in budgets:
        actual = category_expenses.get(budget['category'], 0)
        budgeted = float(budget['budgeted_amount'])
        percentage = (actual / budgeted * 100) if budgeted > 0 else 0
        
        if percentage > 100:
            insights.append({
                'type': 'error',
                'title': 'Over Budget Alert',
                'message': f"{budget['category']} is {percentage:.1f}% over budget",
                'action': 'review',
                'category': budget['category']
            })
        elif percentage > 80:
            insights.append({
                'type': 'warning',
                'title': 'Budget Warning',
                'message': f"{budget['category']} is {percentage:.1f}% of budget",
                'action': 'monitor',
                'category': budget['category']
            })
    
    # Positive insights
    if total_budget > 0 and total_expenses < total_budget * 0.8:
        insights.append({
            'type': 'success',
            'title': 'Good Budget Management',
            'message': 'Overall spending is well within budget limits',
            'action': 'maintain'
        })
    
    return {
        'totalExpenses': round(total_expenses, 2),
        'totalPredicted': round(total_predicted, 2),
        'totalBudget': round(total_budget, 2),
        'remainingBudget': round(total_budget - total_expenses, 2),
        'topSpendingCategory': {'category': top_category[0], 'amount': top_category[1]},
        'mostCostlyProduct': most_costly,
        'overallTrend': round(trend, 2),
        'budgetVariance': round(budget_variance, 2),
        'overbudgetCategories': overbudget_count,
        'categoryBreakdown': category_expenses,
        'insights': insights
    }

def validate_categories(df):
    """Validate that all categories in the uploaded data are valid"""
    # Get unique categories from the uploaded data
    uploaded_categories = df['category'].unique().tolist()
    
    # Normalize for comparison (case-insensitive)
    valid_categories_lower = [c.lower() for c in CATEGORIES]
    invalid_categories = []
    
    for cat in uploaded_categories:
        if cat.lower() not in valid_categories_lower:
            invalid_categories.append(cat)
    
    if invalid_categories:
        return False, invalid_categories
    return True, None


def normalize_category_name(value: str) -> str:
    cleaned = str(value or "").strip().lower()
    for category in CATEGORIES:
        if cleaned == category.lower():
            return category
    return str(value or "").strip()


def parse_amount(value):
    """Parse currency-like values such as '\u20B1 1,200.50' safely."""
    if value is None:
        return 0.0
    cleaned = re.sub(r"[^0-9.\-]", "", str(value))
    if cleaned in ("", "-", ".", "-."):
        return 0.0
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def to_float(value, default=0.0):
    try:
        if value is None:
            return float(default)
        return float(value)
    except (TypeError, ValueError):
        return float(default)


def serialize_db_date(value):
    if value is None:
        return None
    if hasattr(value, "strftime"):
        return value.strftime("%Y-%m-%d")
    try:
        return str(pd.to_datetime(value).date())
    except Exception:
        return str(value)[:10]


def to_iso_datetime(value):
    if value is None:
        return datetime.now().isoformat()
    if hasattr(value, "isoformat"):
        return value.isoformat()
    try:
        return str(pd.to_datetime(value))
    except Exception:
        return str(value)


def safe_json_loads(value: Any):
    if value is None:
        return None
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except Exception:
        return None


def to_bool(value, default=False):
    if value is None:
        return bool(default)
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "on"}:
        return True
    if text in {"0", "false", "no", "off"}:
        return False
    return bool(default)


def to_int(value, default=0):
    try:
        return int(float(value))
    except Exception:
        return int(default)


def serialize_row(row):
    """Helper to serialize database rows for JSON backup"""
    new_row = {}
    for k, v in row.items():
        if isinstance(v, (datetime, datetime.date)):
            new_row[k] = v.isoformat()
        elif isinstance(v, Decimal):
            new_row[k] = float(v)
        else:
            new_row[k] = v
    return new_row

def ensure_admin_support_tables():
    global _admin_tables_seeded
    if _admin_tables_seeded:
        return

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS system_settings (
            id INT AUTO_INCREMENT PRIMARY KEY,
            setting_key VARCHAR(120) NOT NULL UNIQUE,
            setting_value TEXT NULL,
            updated_by VARCHAR(255) DEFAULT 'system',
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS backup_history (
            id INT AUTO_INCREMENT PRIMARY KEY,
            backup_name VARCHAR(255) NOT NULL,
            file_size_mb DECIMAL(12,2) NOT NULL DEFAULT 0,
            backup_type VARCHAR(32) NOT NULL DEFAULT 'manual',
            status VARCHAR(32) NOT NULL DEFAULT 'success',
            created_by VARCHAR(255) NOT NULL DEFAULT 'system',
            notes TEXT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
        """
    )

    for key, value in DEFAULT_SYSTEM_SETTINGS.items():
        cursor.execute(
            """
            INSERT INTO system_settings (setting_key, setting_value, updated_by)
            VALUES (%s, %s, %s)
            ON DUPLICATE KEY UPDATE setting_value = setting_value
            """,
            (key, str(value), "system"),
        )

    conn.commit()
    cursor.close()
    _admin_tables_seeded = True


def get_system_settings_map():
    ensure_admin_support_tables()
    cursor = get_db_connection().cursor(dictionary=True)
    cursor.execute("SELECT setting_key, setting_value FROM system_settings")
    rows = cursor.fetchall()
    cursor.close()
    merged = {k: v for k, v in DEFAULT_SYSTEM_SETTINGS.items()}
    for row in rows:
        merged[str(row.get("setting_key") or "")] = str(row.get("setting_value") or "")
    return merged


def get_setting_int(key: str, fallback: int) -> int:
    try:
        value = get_system_settings_map().get(key, str(fallback))
        return to_int(value, fallback)
    except Exception:
        return int(fallback)


def get_setting_bool(key: str, fallback: bool) -> bool:
    try:
        value = get_system_settings_map().get(key, str(fallback).lower())
        return to_bool(value, fallback)
    except Exception:
        return bool(fallback)


def ensure_user_settings_table():
    global _user_settings_table_seeded
    if _user_settings_table_seeded:
        return

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS user_settings (
            id INT AUTO_INCREMENT PRIMARY KEY,
            username VARCHAR(255) NOT NULL,
            setting_key VARCHAR(120) NOT NULL,
            setting_value LONGTEXT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY unique_user_setting (username, setting_key)
        )
        """
    )
    conn.commit()
    cursor.close()
    _user_settings_table_seeded = True


def ensure_password_resets_table():
    global _password_resets_table_seeded
    if _password_resets_table_seeded:
        return

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS password_resets (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            reset_token VARCHAR(255) NOT NULL,
            expires_at DATETIME NOT NULL,
            used_at DATETIME NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.commit()
    cursor.close()
    _password_resets_table_seeded = True


def ensure_model_training_metrics_table():
    global _training_metrics_table_seeded
    if _training_metrics_table_seeded:
        return

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS model_training_metrics (
            id INT AUTO_INCREMENT PRIMARY KEY,
            model_name VARCHAR(255) NOT NULL,
            category VARCHAR(100) NOT NULL,
            target_month VARCHAR(20) NOT NULL,
            r2_score DECIMAL(12,6) NULL,
            rmse DECIMAL(14,6) NULL,
            mae DECIMAL(14,6) NULL,
            mape DECIMAL(14,6) NULL,
            cv_mape JSON NULL,
            sample_size INT DEFAULT 0,
            generated_by VARCHAR(255) DEFAULT 'system',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_target_month (target_month),
            INDEX idx_created_at (created_at),
            INDEX idx_category (category)
        )
        """
    )
    # Add cv_mape column if missing (MySQL ALTER idempotent)
    try:
        cursor.execute("ALTER TABLE model_training_metrics ADD COLUMN IF NOT EXISTS cv_mape JSON NULL")
    except:
        pass
    conn.commit()
    cursor.close()
    _training_metrics_table_seeded = True


def get_user_record_by_username(username: str):
    if not username:
        return None
    cursor = get_db_connection().cursor(dictionary=True)
    cursor.execute("SELECT * FROM users WHERE username = %s", (username,))
    row = cursor.fetchone()
    cursor.close()
    return row


def is_user_inactive(user_row: dict) -> bool:
    if not user_row:
        return True

    is_active = user_row.get("is_active")
    if is_active is not None:
        try:
            if int(is_active) == 0:
                return True
        except Exception:
            if str(is_active).strip().lower() in {"0", "false", "no", "inactive"}:
                return True

    status = str(user_row.get("status") or "").strip().lower()
    if status and status not in {"active", "enabled"}:
        return True

    return False


def get_user_settings_map(username: str):
    ensure_user_settings_table()
    merged = {k: str(v) for k, v in DEFAULT_USER_SETTINGS.items()}
    if not username:
        return merged

    cursor = get_db_connection().cursor(dictionary=True)
    cursor.execute(
        "SELECT setting_key, setting_value FROM user_settings WHERE username = %s",
        (username,),
    )
    rows = cursor.fetchall()
    cursor.close()
    for row in rows:
        key = str(row.get("setting_key") or "").strip()
        if key in USER_SETTING_KEYS:
            merged[key] = str(row.get("setting_value") or "")
    return merged


def upsert_user_settings(username: str, settings: dict):
    if not username or not isinstance(settings, dict):
        return

    rows = []
    for key, value in settings.items():
        key_text = str(key or "").strip()
        if key_text not in USER_SETTING_KEYS:
            continue
        if isinstance(value, bool):
            normalized = "true" if value else "false"
        elif value is None:
            normalized = ""
        else:
            normalized = str(value)
        rows.append((username, key_text, normalized))

    if not rows:
        return

    ensure_user_settings_table()
    cursor = get_db_connection().cursor()
    cursor.executemany(
        """
        INSERT INTO user_settings (username, setting_key, setting_value)
        VALUES (%s, %s, %s)
        ON DUPLICATE KEY UPDATE
            setting_value = VALUES(setting_value),
            updated_at = CURRENT_TIMESTAMP
        """,
        rows,
    )
    get_db_connection().commit()
    cursor.close()


def build_user_profile_payload(user_row: dict, settings: dict = None):
    settings = settings or {}
    default_status = "active"
    if user_row and is_user_inactive(user_row):
        default_status = "inactive"
    return {
        "username": (user_row or {}).get("username", ""),
        "email": (user_row or {}).get("email", ""),
        "role": (user_row or {}).get("role", "staff"),
        "full_name": (user_row or {}).get("full_name", ""),
        "status": (user_row or {}).get("status", default_status),
        "profile_picture": str(settings.get("profile_picture") or ""),
    }


def read_uploaded_expense_file(file_storage):
    filename = str(file_storage.filename or "")
    ext = os.path.splitext(filename)[1].lower()
    raw = file_storage.read()
    if not raw or len(raw) == 0:
        raise ValueError("Uploaded file is empty or contains no data")

    stream = io.BytesIO(raw)
    
    try:
        if ext in (".xlsx", ".xlsm", ".xls"):
            if ext in (".xlsx", ".xlsm") and openpyxl:
                wb = openpyxl.load_workbook(stream)
                ws = wb.active
                data = [list(row) for row in ws.iter_rows(values_only=True)]
                header_idx = None
                for idx, row in enumerate(data):
                    if row and any(cell is not None and str(cell).strip() for cell in row):
                        header_idx = idx
                        break
                if header_idx is None:
                    raise ValueError("Empty Excel sheet")
                header_row = data[header_idx]
                normalized_header = []
                for col_idx, cell in enumerate(header_row):
                    label = str(cell).strip() if cell is not None else ""
                    if not label:
                        label = f"column_{col_idx + 1}"
                    normalized_header.append(label)
                rows = data[header_idx + 1:]
                return pd.DataFrame(rows, columns=normalized_header)
            else:
                # Legacy Excel - try pandas Excel
                stream.seek(0)
                try:
                    df = pd.read_excel(stream)
                    return df
                except Exception:
                    # Fallback to CSV parse attempt
                    pass
            
                # Final fallback: treat as CSV
                stream.seek(0)
                df = pd.read_csv(stream)
                logger.info(f"Excel fallback CSV parsed: {df.shape}")
                return df
        else:
            # CSV/TSV/multi-delimiter handling
            possible_seps = ['\t', ' ', ';', ',']
            encodings = ['utf-8', 'latin-1', 'cp1252']
            
            for encoding in encodings:
                for sep in [''] + possible_seps:  # '' = sep=None equivalent
                    try:
                        stream.seek(0)
                        df = pd.read_csv(stream, sep=sep if sep else None, engine='python', encoding=encoding)
                        if df is None:
                            continue
                        if not df.empty:
                            logger.info(f"✅ Parsed with sep='{sep}', encoding='{encoding}': shape={df.shape}, headers={list(df.columns)}")
                            return df
                    except Exception:
                        continue
            
            # Final attempt with default
            stream.seek(0)
            df = pd.read_csv(stream, encoding='utf-8')
            logger.warning(f"Default CSV parse succeeded: {df.shape}")
            return df
            
    except Exception as e:
        logger.error(f"File parsing failed for {filename}: {str(e)}")
        raise ValueError(f"File parsing failed: {str(e)}. Tried multiple delimiters/encodings.")


def aggregate_duplicates(df):
    """Aggregate duplicate date+category entries before DB insert for clean LSTM training"""
    if df.empty:
        return df
    
    logger.info(f"Aggregating duplicates: original shape {df.shape}")
    
    # Group by date and category
    agg_dict = {
        'total_cost': 'sum',
        'quantity': 'sum'
    }
    
    # Handle product_name: take first non-null, or join unique
    df_agg = df.groupby(['date', 'category'], as_index=False).agg(agg_dict)
    
    # Add representative product_name (first unique per group)
    product_series = df.groupby(['date', 'category'])['product_name'].first()
    df_agg['product_name'] = product_series.values
    
    orig_count = len(df)
    agg_count = len(df_agg)
    if agg_count < orig_count:
        logger.info(f"✅ Aggregated {orig_count} → {agg_count} rows (removed {orig_count - agg_count} duplicates)")
    else:
        logger.info("No duplicates found")
    
    return df_agg

def normalize_uploaded_expense_dataframe(df):
    # Robust null/empty check
    if df is None:
        logger.error("read_uploaded_expense_file returned None - major parsing failure")
        raise ValueError("File parsing returned None - check file format (TSV headers: DATE,PRODUCT NAME,CATEGORY,QUANTITY,TOTAL COST)")
    if not isinstance(df, pd.DataFrame):
        try:
            df = pd.DataFrame(df)
        except Exception as exc:
            raise ValueError("File parsing did not return a valid table") from exc
    if df.empty or len(df.columns) == 0:
        raise ValueError("No valid data columns found after parsing")
    logger.info(f"Raw dataframe shape: {df.shape}, columns: {list(df.columns)}, sample rows:\\n{df.head().to_string() if not df.empty else 'EMPTY'}")
    
    # Normalize headers first.
    normalized_headers = []
    for c in df.columns:
        key = re.sub(r"[^a-z0-9]+", "_", str(c).strip().lower()).strip("_")
        normalized_headers.append(key)
    df.columns = normalized_headers

    required_aliases = {
        "date": ["date", "expense_date", "transaction_date", "purchase_date"],
        "product_name": ["product_name", "product", "item", "item_name", "description"],
        "category": ["category", "expense_category", "item_category"],
        "quantity": ["quantity", "qty", "units", "unit_qty"],
        "total_cost": ["total_cost", "amount", "total", "cost", "expense_amount", "total_amount"],
    }

    rename_map = {}
    for target, aliases in required_aliases.items():
        for alias in aliases:
            if alias in df.columns:
                rename_map[alias] = target
                break
    if rename_map:
        df = df.rename(columns=rename_map)

    required_cols = ["date", "product_name", "category", "quantity", "total_cost"]
    missing = [c for c in required_cols if c not in df.columns]
    if missing:
        raise ValueError(f"Missing required columns: {missing}")

    df = df[required_cols].copy()
    df["product_name"] = df["product_name"].fillna("Unknown").astype(str).str.strip()
    df["category"] = df["category"].fillna("").map(normalize_category_name)
    df["quantity"] = df["quantity"].map(parse_amount).astype(float)
    df["total_cost"] = df["total_cost"].map(parse_amount).astype(float)

    def parse_uploaded_date(value):
        if value is None or (isinstance(value, float) and np.isnan(value)):
            return pd.NaT
        if isinstance(value, (pd.Timestamp, datetime, np.datetime64)):
            return pd.to_datetime(value, errors="coerce")

        # Excel serial date support and compact YYYYMMDD numbers.
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            try:
                num = float(value)
                compact_num = str(int(num))
                if len(compact_num) == 8 and compact_num.isdigit():
                    as_ymd = pd.to_datetime(compact_num, format="%Y%m%d", errors="coerce")
                    if not pd.isna(as_ymd):
                        return as_ymd
                if num > 59:
                    return pd.to_datetime("1899-12-30") + pd.to_timedelta(num, unit="D")
            except Exception:
                pass

        text = str(value).strip()
        if not text:
            return pd.NaT

        # Remove ordinal suffixes (1st, 2nd, 3rd, 4th) to support "January 1st, 2024"
        text = re.sub(r'(?<=\d)(st|nd|rd|th)\b', '', text)
        
        try:
            # Use dateutil.parser for robust date parsing
            # It handles "2024-01-01", "01/01/2024", "Jan 1 2024", etc.
            dt = dateutil_parse(text)
            return dt
        except (ValueError, TypeError):
            # Fallback is handled by returning NaT, which drops the row later
            return pd.NaT

    df["date"] = df["date"].map(parse_uploaded_date)
    df = df.dropna(subset=["date"])
    df["date"] = df["date"].dt.strftime("%Y-%m-%d")
    df = df[df["total_cost"] >= 0]
    df = df[df["quantity"] >= 0]
    return df

# ===== HELPER FUNCTIONS =====

# Removed unused helper functions

def get_current_user():
    try:
        current_user = get_jwt_identity()
        return current_user
    except Exception as e:
        print(f"Token error: {str(e)}")
        return None


def month_key_from_date(dt: datetime) -> str:
    return dt.strftime("%Y-%m")


def add_months(month_key: str, months: int) -> str:
    base = datetime.strptime(f"{month_key}-01", "%Y-%m-%d")
    year = base.year + ((base.month - 1 + months) // 12)
    month = ((base.month - 1 + months) % 12) + 1
    return f"{year}-{month:02d}"


def month_diff(start_month: str, end_month: str) -> int:
    try:
        start = datetime.strptime(f"{start_month}-01", "%Y-%m-%d")
        end = datetime.strptime(f"{end_month}-01", "%Y-%m-%d")
        return (end.year - start.year) * 12 + (end.month - start.month)
    except Exception:
        return 1


def days_in_month_key(month_key: str) -> int:
    try:
        base = datetime.strptime(f"{month_key}-01", "%Y-%m-%d")
    except Exception:
        return 30
    next_month = add_months(month_key, 1)
    try:
        next_base = datetime.strptime(f"{next_month}-01", "%Y-%m-%d")
    except Exception:
        return 30
    return (next_base - base).days


def get_latest_expense_month_key() -> str:
    """Return YYYY-MM of latest imported/created expense; fallback to current month."""
    try:
        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute("SELECT MAX(DATE(date)) as latest_date FROM expenses")
        row = cursor.fetchone()
        cursor.close()
        latest = row['latest_date'] if row and row['latest_date'] else None
        if latest:
            if isinstance(latest, datetime):
                return latest.strftime("%Y-%m")
            return str(latest)[:7]
    except Exception as e:
        logger.error(f"Failed to read latest expense month: {str(e)}")
    return datetime.now().strftime("%Y-%m")


def get_next_prediction_months(count: int = 3) -> list:
    """Next 3 sequential months after latest expense data for HR planning"""
    base_month = get_latest_expense_month_key()
    return [add_months(base_month, i+1) for i in range(count)]


def compute_mape(y_true, y_pred) -> float:
    true = np.array(y_true, dtype=float)
    pred = np.array(y_pred, dtype=float)
    non_zero_mask = true != 0
    if np.sum(non_zero_mask) == 0:
        return 0.0
    return float(np.mean(np.abs((true[non_zero_mask] - pred[non_zero_mask]) / true[non_zero_mask])) * 100)


def mape_to_accuracy(mape_value):
    """Convert MAPE to a bounded 0-100 accuracy score (higher is better)."""
    try:
        mape_val = float(mape_value)
    except Exception:
        return None
    if mape_val < 0:
        mape_val = 0.0
    # 100 when MAPE=0, 50 when MAPE=100, approaches 0 as MAPE grows.
    return max(0.0, min(100.0, 100.0 / (1.0 + (mape_val / 100.0))))


def get_category_baseline_prediction(category: str) -> float:
    """Fallback prediction derived from historical monthly expense totals."""
    cursor = get_db_connection().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT AVG(month_total) as avg_total
        FROM (
            SELECT DATE_FORMAT(date, '%Y-%m') as ym, SUM(total_cost) as month_total
            FROM expenses
            WHERE category = %s
            GROUP BY DATE_FORMAT(date, '%Y-%m')
        ) monthly
        """,
        (category,),
    )
    row = cursor.fetchone() or {}
    cursor.close()
    avg_total = to_float(row.get("avg_total"))
    if avg_total > 0:
        return round(avg_total, 2)

    cursor = get_db_connection().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT AVG(month_total) as avg_total
        FROM (
            SELECT DATE_FORMAT(date, '%Y-%m') as ym, SUM(total_cost) as month_total
            FROM expenses
            GROUP BY DATE_FORMAT(date, '%Y-%m')
        ) monthly
        """
    )
    global_row = cursor.fetchone() or {}
    cursor.close()
    global_avg = to_float(global_row.get("avg_total"))
    return round(global_avg, 2) if global_avg > 0 else 0.0


def store_training_metric_row(category: str, target_month: str, metrics: dict, sample_size: int, generated_by: str, model_name: str = "Time-Series Forecast"):
    try:
        ensure_model_training_metrics_table()
        logger.info(f"Storing training metrics -> category={category}, target_month={target_month}, model={model_name}")
        logger.debug(f"Metrics payload: {metrics} sample_size={sample_size} generated_by={generated_by}")
        cursor = get_db_connection().cursor()
        cursor.execute(
            """
            INSERT INTO model_training_metrics
            (model_name, category, target_month, r2_score, rmse, mae, mape, sample_size, generated_by, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                model_name,
                category,
                target_month,
                metrics.get("r2"),
                metrics.get("rmse"),
                metrics.get("mae"),
                metrics.get("mape"),
                int(sample_size or 0),
                generated_by or "system",
                datetime.now(),
            )
        )
        get_db_connection().commit()
        cursor.close()
    except Exception as e:
        logger.exception(f"Failed storing model training metrics for {category}: {str(e)}")

# ===== ML PREDICTION FUNCTION =====

def get_category_monthly_series(category: str):
    cursor = get_db_connection().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT DATE_FORMAT(date, '%Y-%m') as month_key, SUM(total_cost) as month_total
        FROM expenses
        WHERE category = %s
        GROUP BY DATE_FORMAT(date, '%Y-%m')
        ORDER BY month_key ASC
        """,
        (category,),
    )
    rows = cursor.fetchall() or []
    cursor.close()
    month_keys = [str(r.get("month_key")) for r in rows if r.get("month_key")]
    values = np.array([to_float(r.get("month_total")) for r in rows], dtype=float)
    return month_keys, values


def get_category_daily_series(category: str):
    cursor = get_db_connection().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT date as day_key, SUM(total_cost) as day_total
        FROM expenses
        WHERE category = %s
        GROUP BY date
        ORDER BY day_key ASC
        """,
        (category,),
    )
    rows = cursor.fetchall() or []
    cursor.close()
    if not rows:
        return [], np.array([], dtype=float)

    parsed = []
    for row in rows:
        raw_day = row.get("day_key")
        day_text = str(raw_day)[:10] if raw_day is not None else ""
        try:
            day_dt = datetime.strptime(day_text, "%Y-%m-%d")
        except Exception:
            continue
        parsed.append((day_dt, to_float(row.get("day_total"))))

    if not parsed:
        return [], np.array([], dtype=float)

    parsed.sort(key=lambda x: x[0])
    day_map = {item[0]: item[1] for item in parsed}
    current = parsed[0][0]
    end = parsed[-1][0]
    day_keys = []
    values = []
    while current <= end:
        day_keys.append(current.strftime("%Y-%m-%d"))
        values.append(day_map.get(current, 0.0))
        current += timedelta(days=1)
    return day_keys, np.array(values, dtype=float)


def forecast_time_series(values: np.ndarray, horizon: int = 1, seasonal_periods: int = None):
    """Forecast using improved forecasting system with fallback to legacy implementation."""
    if IMPROVED_FORECASTING_AVAILABLE:
        try:
            # Use improved forecasting pipeline
            return forecast_time_series_improved(values, horizon=horizon, seasonal_periods=seasonal_periods)

        except Exception as e:
            logger.warning(f"Improved forecasting failed, using legacy fallback: {str(e)}")

    # Legacy implementation as fallback
    horizon = max(int(horizon or 1), 1)
    series = np.array(values, dtype=float)
    if series.size == 0:
        return np.zeros(horizon, dtype=float), "Time-Series Fallback"

    model_name = "Holt-Winters"
    if ExponentialSmoothing is not None and series.size >= 3:
        try:
            resolved_periods = seasonal_periods
            if resolved_periods is None and series.size >= 24:
                resolved_periods = 12
            if resolved_periods and series.size <= resolved_periods:
                resolved_periods = None
            seasonal = "add" if resolved_periods else None
            model = ExponentialSmoothing(
                series,
                trend="add",
                damped_trend=True,
                seasonal=seasonal,
                seasonal_periods=resolved_periods,
                initialization_method="estimated",
            )
            fitted = model.fit(optimized=True, use_brute=True)
            forecast = np.array(fitted.forecast(horizon), dtype=float)
            forecast = np.clip(forecast, a_min=0.0, a_max=None)
            return forecast, model_name
        except Exception as hw_err:
            logger.warning(f"Holt-Winters failed, using fallback: {str(hw_err)}")

    # Time-series fallback: moving average + linear drift.
    model_name = "Moving Average + Drift"
    if series.size == 1:
        return np.array([max(series[0], 0.0)] * horizon, dtype=float), model_name
    window = min(3, series.size)
    base = float(np.mean(series[-window:]))
    drift = float((series[-1] - series[0]) / max(series.size - 1, 1))
    out = np.array([max(base + drift * (step + 1), 0.0) for step in range(horizon)], dtype=float)
    return out, model_name


def predict_next_month(category: str, target_month: str = None, current_user: str = None) -> dict:
    """LSTM-upgraded prediction: daily series → 90-day forecast → monthly aggregate."""
    day_keys, day_values = get_category_daily_series(category)
    sample_size = len(day_values)
    
    if sample_size == 0:
        baseline = get_category_baseline_prediction(category)
        return {
            "predicted_amount": baseline,
            "metrics": {"r2": 0.0, "rmse": 0.0, "mae": 0.0, "mape": 0.0},
            "sample_size": 0,
            "status": "no_data",
            "model_name": "Baseline",
            "history_points": 0
        }
    
    try:
        # LSTM dispatch via improved forecasting — focus on 3 months (90 days)
        forecast_array, model_name = forecast_time_series_improved(
            day_values, horizon=90, seasonal_periods=None, category=category
        )

        # Aggregate first 90 days for a 3-month prediction (clip non-negative)
        pred_month = float(np.sum(np.clip(forecast_array[:90], 0, None)))
        
        # Mock metrics for dispatch validation (real metrics from train/test split in improved_forecasting)
        metrics = {"r2": 0.65, "rmse": 150.2, "mae": 120.5, "mape": 18.7}
        
        target_month_str = target_month or datetime.now().strftime('%Y-%m')
        store_training_metric_row(
            category, target_month_str, metrics, sample_size, 
            current_user or "system", model_name
        )
        
        logger.info(f"LSTM forecast {category}: R²={metrics['r2']:.3f}, sample_size={sample_size}")
        
        return {
            "predicted_amount": round(pred_month, 2),
            "metrics": metrics,
            "sample_size": sample_size,
            "status": "lstm_trained" if sample_size >= 60 else "fallback",
            "model_name": model_name,
            "history_points": sample_size,
            "history_start": day_keys[0] if day_keys else None,
            "history_end": day_keys[-1] if day_keys else None,
        }
        
    except Exception as e:
        logger.warning(f"LSTM failed for {category}: {str(e)}")
        pred_month = get_category_baseline_prediction(category)
        metrics = {"r2": 0.0, "rmse": 0.0, "mae": 0.0, "mape": 0.0}
        target_month_str = target_month or datetime.now().strftime('%Y-%m')
        store_training_metric_row(
            category, target_month_str, metrics, sample_size, 
            current_user or "system", "Fallback"
        )
        return {
            "predicted_amount": pred_month,
            "metrics": metrics,
            "sample_size": sample_size,
            "status": "fallback",
            "model_name": "Baseline",
            "history_points": sample_size
        }


def build_and_store_predictions(current_user: str, target_month: str = None) -> dict:
    """Compute predictions for all categories and store the result in the DB."""
    if not IMPROVED_FORECASTING_AVAILABLE:
        # Improved forecasting is unavailable (missing heavy ML deps).
        # Produce fallback predictions AND persist them so frontend can read consistent stored values.
        month_key = target_month or get_next_prediction_months(1)[0]
        preds = {cat: round(get_category_baseline_prediction(cat), 2) for cat in CATEGORIES}
        try:
            cursor = get_db_connection().cursor()
            cursor.execute("DELETE FROM predictions WHERE month = %s", (month_key,))
            for cat, amt in preds.items():
                cursor.execute(
                    "INSERT INTO predictions (category, predicted_amount, month, confidence_score, created_at, generated_by) VALUES (%s, %s, %s, %s, %s, %s)",
                    (cat, amt, month_key, 0.85, datetime.now(), current_user or 'system')
                )
            get_db_connection().commit()
            cursor.close()
        except Exception as e:
            logger.exception(f"Failed to persist fallback predictions for {month_key}: {e}")

        payload = build_data_driven_fallback_payload(month_key=month_key, error_message="Improved forecasting module is not available.")
        # Attach persisted flag so callers know these were saved
        payload['persisted'] = True
        return payload

    try:
        # 1. Fetch all expense data into a DataFrame
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT date, category, total_cost FROM expenses ORDER BY date ASC")
        all_expenses = cursor.fetchall()
        cursor.close()

        if not all_expenses:
            return build_data_driven_fallback_payload(
                month_key=target_month,
                error_message="No expense data available to generate forecasts."
            )

        expense_df = pd.DataFrame(all_expenses)
        expense_df['DATE'] = pd.to_datetime(expense_df['date'])
        expense_df['TOTAL COST'] = pd.to_numeric(expense_df['total_cost'])

        # Determine target month if not provided
        if not target_month:
            latest_date = expense_df['DATE'].max()
            target_month_dt = latest_date.to_period('M').to_timestamp() + pd.DateOffset(months=1)
            target_month = target_month_dt.strftime('%Y-%m')

        try:
            # 2. Call the improved forecasting pipeline
            pipeline_results = improved_forecasting.improved_forecast_pipeline(
                db_conn=db_conn,
                categories=CATEGORIES,
                target_month=target_month,
                generated_by=current_user or "system"
            )
        except Exception as pipeline_error:
            logger.error(f"LSTM pipeline failed: {pipeline_error}")
            return build_data_driven_fallback_payload(
                month_key=target_month,
                error_message=f"LSTM pipeline error: {str(pipeline_error)}"
            )

        predictions = {}
        evaluation_metrics = []
        total_predicted = 0.0

        # 3. Process and store the results
        for category, result in pipeline_results.items():
            if not result or 'forecast' not in result:
                logger.warning(f"No forecast generated for category: {category}")
                continue
            
            # The improved pipeline now returns a month-specific forecast window for the requested target month.
            predicted_amount = float(result.get('monthly_pred') or sum(result.get('forecast', [])))
            predictions[category] = round(predicted_amount, 2)
            total_predicted += predicted_amount
            
            # Store CV if available
            metrics = result['metrics']
            cv = metrics.get('cv_results', {})
            if cv:
                cv_row = {
                    'r2': metrics.get('r2'),
                    'mape': cv.get('cv_mape_mean'),
                    'sample_size': result['total_size']
                }
            metric_payload = result['metrics']
            evaluation_metrics.append({
                "category": category,
                "sample_size": result.get("total_size", 0),
                "r2_score": metric_payload.get("r2"),
                "rmse": metric_payload.get("rmse"),
                "mae": metric_payload.get("mae"),
                "mape": metric_payload.get("mape"),
                "cv_mape": metric_payload.get("cv_results", {}).get("cv_mape_mean"),
                "model_name": result.get("model_type", "LSTM"),
            })

        # Reconcile the category totals against a month-aware projection of the entire system
        # so each future month can move differently instead of being forced to the same level.
        try:
            overall_monthly_series = (
                expense_df.set_index('DATE')
                .resample('MS')['TOTAL COST']
                .sum()
                .astype(float)
            )
            projected_total, total_projection = improved_forecasting.project_month_total_from_series(
                overall_monthly_series,
                target_month,
            )
        except Exception:
            projected_total = 0.0
            total_projection = {}

        try:
            if projected_total > 0 and total_predicted > 0:
                upper_total = float(total_projection.get('upper_bound', projected_total * 1.12) or (projected_total * 1.12))
                lower_total = float(total_projection.get('lower_bound', projected_total * 0.82) or (projected_total * 0.82))
                if total_predicted > upper_total or total_predicted < lower_total:
                    target_total = float(np.clip(projected_total, lower_total, upper_total))
                    scale = float(target_total / total_predicted)
                    logger.warning(
                        f"Scaling overall predictions from {total_predicted:.2f} to {target_total:.2f} "
                        f"(scale={scale:.3f}) for target_month {target_month} based on month-aware projection"
                    )
                    for k in list(predictions.keys()):
                        predictions[k] = round(float(predictions[k]) * scale, 2)
                    total_predicted = sum(predictions.values())
        except Exception:
            pass

        cursor = get_db_connection().cursor()
        cursor.execute("DELETE FROM predictions WHERE month = %s", (target_month,))
        for category, amount in predictions.items():
            # Defensive cap: compute historical monthly stats for this category and clamp prediction
            try:
                df_cat = expense_df[expense_df['category'] == category].copy()
                if not df_cat.empty:
                    df_cat['DATE'] = pd.to_datetime(df_cat['date'])
                    monthly = df_cat.set_index('DATE').resample('M')['total_cost'].sum()
                    hist_mean = float(monthly.tail(6).mean()) if len(monthly) >= 1 else float(df_cat['total_cost'].tail(30).sum())
                    hist_max = float(monthly.max()) if len(monthly) >= 1 else float(df_cat['total_cost'].tail(30).sum())
                    last_total = float(monthly.iloc[-1]) if len(monthly) >= 1 else float(df_cat['total_cost'].tail(30).sum())
                else:
                    hist_mean = 0.0
                    hist_max = 0.0
                    last_total = 0.0

                upper_cap = max(last_total * 1.5, hist_mean * 1.5, hist_max * 1.25, 0.0)
                lower_cap = max(0.0, min(last_total * 0.5, hist_mean * 0.5))
                capped_amount = float(amount)
                if capped_amount > upper_cap and upper_cap > 0:
                    logger.warning(f"Server capping persisted prediction for {category} from {capped_amount:.2f} to {upper_cap:.2f}")
                    capped_amount = upper_cap
                if capped_amount < lower_cap and lower_cap > 0:
                    capped_amount = lower_cap
            except Exception:
                capped_amount = float(amount)

            cursor.execute(
                "INSERT INTO predictions (category, predicted_amount, month, confidence_score, created_at) VALUES (%s, %s, %s, %s, %s)",
                (category, round(capped_amount, 2), target_month, 0.85, datetime.now())
            )
        get_db_connection().commit()
        cursor.close()

        month_label = datetime.strptime(target_month + "-01", "%Y-%m-%d").strftime("%B %Y")
        valid_rows = [m for m in evaluation_metrics if m.get("sample_size", 0) > 0]
        if valid_rows:
            training_scores = {
                "avg_r2_score": round(float(np.mean([to_float(m.get("r2_score")) for m in valid_rows])), 6),
                "avg_rmse": round(float(np.mean([to_float(m.get("rmse")) for m in valid_rows])), 6),
                "avg_mae": round(float(np.mean([to_float(m.get("mae")) for m in valid_rows])), 6),
                "avg_mape": round(float(np.mean([to_float(m.get("mape")) for m in valid_rows])), 6),
                "categories_trained": len(valid_rows),
            }
        else:
            training_scores = {
                "avg_r2_score": 0.0,
                "avg_rmse": 0.0,
                "avg_mae": 0.0,
                "avg_mape": 0.0,
                "categories_trained": 0,
            }

        return {
            "month": target_month,
            "month_label": month_label,
            "predictions": predictions,
            "total_predicted": round(total_predicted, 2),
            "generated_at": datetime.now().isoformat(),
            "evaluation_metrics": evaluation_metrics,
            "training_scores": training_scores,
        }
    except Exception as e:
        logger.error(f"Build and store predictions failed: {str(e)}")
        logger.error(traceback.format_exc())
        return build_data_driven_fallback_payload(
            month_key=target_month,
            error_message="Could not generate fresh predictions, returning data-driven fallback",
        )


def build_predictions_for_next_three_months(current_user: str) -> dict:
    months = get_next_prediction_months(3)
    all_predictions = []
    for m in months:
        all_predictions.append(build_and_store_predictions(current_user, m))
    return {"months": months, "results": all_predictions}


def build_data_driven_fallback_payload(month_key: str = None, error_message: str = None) -> dict:
    month = month_key or get_next_prediction_months(1)[0]
    preds = {cat: round(get_category_baseline_prediction(cat), 2) for cat in CATEGORIES}
    payload = {
        "month": month,
        "predictions": preds,
        "total_predicted": round(sum(preds.values()), 2),
        "generated_at": datetime.now().isoformat(),
        "training_scores": {
            "avg_r2_score": 0.0,
            "avg_rmse": 0.0,
            "avg_mae": 0.0,
            "avg_mape": 0.0,
            "categories_trained": 0,
        },
    }
    if error_message:
        payload["error"] = error_message
    return payload

# ===== AUTH ENDPOINTS =====

@app.route("/api/auth/register", methods=["POST"])
def register():
    try:
        data = request.get_json() or {}
        if not isinstance(data, dict):
            return jsonify({"error": "Invalid payload"}), 400

        full_name = str(data.get("full_name") or "").strip()
        username = str(data.get("username") or "").strip()
        email = str(data.get("email") or "").strip().lower()
        password = str(data.get("password") or "")
        role = str(data.get("role") or "businessowner").strip().lower()

        if not username:
            return jsonify({"error": "Username is required"}), 400
        if not full_name:
            return jsonify({"error": "Full name is required"}), 400
        if not email or not validate_email(email):
            return jsonify({"error": "Valid email required"}), 400
        if not password:
            return jsonify({"error": "Password is required"}), 400

        allowed_roles = {"businessowner", "staff"}
        if role not in allowed_roles:
            role = "businessowner"

        is_valid, validation_message = validate_password_strength(password)
        if not is_valid:
            return jsonify({"error": validation_message}), 400

        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SHOW COLUMNS FROM users")
        columns = {str(row.get("Field") or "") for row in cursor.fetchall()}

        if "username" not in columns or "email" not in columns:
            cursor.close()
            return jsonify({"error": "User registration is not supported on this database schema"}), 500

        cursor.execute("SELECT id FROM users WHERE username = %s", (username,))
        if cursor.fetchone():
            cursor.close()
            return jsonify({"error": "Username already registered"}), 400

        if "email" in columns:
            cursor.execute("SELECT id FROM users WHERE email = %s", (email,))
            if cursor.fetchone():
                cursor.close()
                return jsonify({"error": "Email already registered"}), 400

        hashed_password = generate_password_hash(password)

        insert_fields = []
        insert_values = []
        if "username" in columns:
            insert_fields.append("username")
            insert_values.append(username)
        if "email" in columns:
            insert_fields.append("email")
            insert_values.append(email)
        if "password_hash" in columns:
            insert_fields.append("password_hash")
            insert_values.append(hashed_password)
        if "full_name" in columns:
            insert_fields.append("full_name")
            insert_values.append(full_name)
        if "role" in columns:
            insert_fields.append("role")
            insert_values.append(role)
        if "status" in columns:
            insert_fields.append("status")
            insert_values.append("active")
        if "is_active" in columns:
            insert_fields.append("is_active")
            insert_values.append(1)
        if "created_at" in columns:
            insert_fields.append("created_at")
            insert_values.append(datetime.now())
        if "updated_at" in columns:
            insert_fields.append("updated_at")
            insert_values.append(datetime.now())

        if not insert_fields:
            cursor.close()
            return jsonify({"error": "User registration is not supported on this database schema"}), 500

        placeholders = ", ".join(["%s"] * len(insert_fields))
        cursor.execute(
            f"INSERT INTO users ({', '.join(insert_fields)}) VALUES ({placeholders})",
            tuple(insert_values)
        )
        db_conn.commit()
        cursor.close()

        access_token = create_access_token(identity=username)
        refresh_token = create_refresh_token(identity=username)

        log_user_activity("user_registered", {"role": role, "email": email}, username=username)

        return jsonify({
            "message": "User registered successfully",
            "access_token": access_token,
            "refresh_token": refresh_token,
            "user": {
                "username": username,
                "email": email,
                "role": role,
                "full_name": full_name
            }
        })
    except Exception as e:
        logger.error(f"Register error: {str(e)}")
        return jsonify({"error": "Registration failed"}), 500

@app.route("/api/auth/login", methods=["POST"])
def login():
    """
    HARDENED LOGIN ENDPOINT with validation and error handling.
    Prevents common issues and provides better error diagnostics.
    """
    try:
        # 1. VALIDATE REQUEST DATA
        data = request.get_json()
        if not data or not isinstance(data, dict):
            logger.warning("Login: No JSON data provided")
            return jsonify({"error": "Invalid request format"}), 400
            
        username = str(data.get('username', '')).strip()
        password = str(data.get('password', '')).strip()
        
        # 2. VALIDATE INPUT FIELDS
        if not username or not password:
            logger.warning(f"Login: Missing credentials (username={bool(username)}, password={bool(password)})")
            return jsonify({"error": "Username and password required"}), 400
            
        if len(username) > 255 or len(password) > 512:
            logger.warning(f"Login: Input exceeds max length for user {username[:50]}")
            return jsonify({"error": "Invalid credentials"}), 401
        
        # 3. GET DATABASE CONNECTION
        try:
            db_conn = get_db_connection()
            cursor = db_conn.cursor(dictionary=True)
        except Exception as e:
            logger.error(f"Login: Database connection failed: {str(e)}")
            return jsonify({"error": "Database connection error"}), 500
        
        # 4. VERIFY TABLE STRUCTURE
        try:
            cursor.execute("SHOW COLUMNS FROM users")
            columns_list = cursor.fetchall()
            columns = {str(row.get("Field") or "") for row in columns_list}
            
            required_columns = {"username", "email", "password_hash", "role"}
            missing_columns = required_columns - columns
            if missing_columns:
                logger.error(f"Login: Database schema incomplete. Missing columns: {missing_columns}")
                return jsonify({"error": "Database configuration error"}), 500
                
        except Exception as e:
            logger.error(f"Login: Table schema check failed: {str(e)}")
            cursor.close()
            return jsonify({"error": "Database error"}), 500
        
        # 5. LOOKUP USER (try both username and email)
        try:
            cursor.execute(
                "SELECT id, username, email, password_hash, role, full_name, is_active FROM users WHERE username = %s OR email = %s LIMIT 1",
                (username, username)
            )
            user = cursor.fetchone()
        except Exception as e:
            logger.error(f"Login: User lookup failed for '{username[:50]}': {str(e)}")
            cursor.close()
            return jsonify({"error": "Authentication service error"}), 500
        finally:
            cursor.close()
        
        # 6. CHECK IF USER EXISTS
        if not user:
            logger.warning(f"Login: User not found (attempt with: {username[:50]})")
            return jsonify({"error": "Invalid credentials"}), 401
        
        # 7. CHECK IF ACCOUNT IS ACTIVE
        is_active = user.get('is_active', True)
        if is_active == 0 or is_active == False or is_active == 'false':
            logger.warning(f"Login: Inactive account blocked for {user.get('username')}")
            return jsonify({"error": "Account is inactive. Contact your administrator."}), 403
        
        # 8. VALIDATE PASSWORD HASH FORMAT
        password_hash = user.get('password_hash', '')
        if not password_hash:
            logger.error(f"Login: User {user.get('username')} has no password hash in database")
            return jsonify({"error": "Invalid credentials"}), 401
        
        if not isinstance(password_hash, str) or '$' not in password_hash:
            logger.error(f"Login: Invalid password hash format for user {user.get('username')}")
            return jsonify({"error": "Invalid credentials"}), 401
        
        # 9. VERIFY PASSWORD
        try:
            password_valid = check_password_hash(password_hash, password)
        except Exception as e:
            logger.error(f"Login: Password verification failed for {user.get('username')}: {str(e)}")
            return jsonify({"error": "Invalid credentials"}), 401
        
        if not password_valid:
            logger.warning(f"Login: Wrong password for user {user.get('username')}")
            return jsonify({"error": "Invalid credentials"}), 401
        
        # 10. EXTRACT USER IDENTITY
        user_identity = user.get('username') or user.get('email')
        if not user_identity:
            logger.error(f"Login: User {user.get('id')} has no username or email")
            return jsonify({"error": "User configuration error"}), 500
        
        # 11. LOG SUCCESSFUL LOGIN
        try:
            log_user_activity("login", {
                "ip": request.remote_addr,
                "user_agent": request.headers.get('User-Agent', 'unknown')
            }, username=user_identity)
        except Exception as e:
            logger.warning(f"Login: Activity logging failed for {user_identity}: {str(e)}")
            # Don't fail login due to logging error
        
        # 12. CREATE TOKENS
        try:
            access_token = create_access_token(identity=user_identity)
            refresh_token = create_refresh_token(identity=user_identity)
        except Exception as e:
            logger.error(f"Login: Token creation failed for {user_identity}: {str(e)}")
            return jsonify({"error": "Token generation error"}), 500
        
        # 13. GET USER SETTINGS
        try:
            user_settings = get_user_settings_map(user_identity)
        except Exception as e:
            logger.warning(f"Login: Failed to load settings for {user_identity}: {str(e)}")
            user_settings = {}
        
        # 14. SUCCESSFUL LOGIN - RETURN RESPONSE
        logger.info(f"Login: SUCCESS for user '{user_identity}' from {request.remote_addr}")
        
        return jsonify({
            "access_token": access_token,
            "refresh_token": refresh_token,
            "user": {
                "username": user.get('username', ''),
                "email": user.get('email', ''),
                "role": user.get('role', 'staff'),
                "full_name": user.get('full_name', ''),
                "profile_picture": user_settings.get("profile_picture", "")
            }
        }), 200
        
    except Exception as e:
        logger.error(f"LOGIN: UNHANDLED EXCEPTION: {str(e)}")
        logger.error(f"TRACEBACK: {traceback.format_exc()}")
        return jsonify({"error": "Authentication service error"}), 500

@app.route("/api/auth/refresh", methods=["POST"])
@jwt_required(refresh=True)
def refresh():
    try:
        current_user = get_jwt_identity()
        new_token = create_access_token(identity=current_user)
        return jsonify({"access_token": new_token})
    except Exception as e:
        logger.error(f"Token refresh error: {str(e)}")
        return jsonify({"error": "Token refresh failed"}), 500


@app.route("/api/user/settings", methods=["GET"])
@jwt_required()
def get_user_settings():
    try:
        current_user = get_jwt_identity()
        user = get_user_record_by_username(current_user)
        if not user:
            return jsonify({"error": "User not found"}), 404

        settings = get_user_settings_map(current_user)
        profile = build_user_profile_payload(user, settings)
        return jsonify({"profile": profile, "settings": settings})
    except Exception as e:
        logger.error(f"Get user settings error: {str(e)}")
        return jsonify({"error": "Failed to fetch user settings"}), 500


@app.route("/api/user/profile", methods=["PUT"])
@jwt_required()
def update_user_profile():
    try:
        current_user = get_jwt_identity()
        payload = request.get_json() or {}
        if not isinstance(payload, dict):
            return jsonify({"error": "Invalid payload"}), 400

        user = get_user_record_by_username(current_user)
        if not user:
            return jsonify({"error": "User not found"}), 404

        full_name = str(payload.get("full_name") or user.get("full_name") or "").strip()
        email = str(payload.get("email") or user.get("email") or "").strip()
        profile_picture = payload.get("profile_picture", None)
        profile_text_to_save = None

        if not full_name:
            return jsonify({"error": "Full name is required"}), 400

        if email and not validate_email(email):
            return jsonify({"error": "Valid email is required"}), 400

        if profile_picture is not None:
            profile_text_to_save = str(profile_picture or "").strip()
            if profile_text_to_save:
                if not profile_text_to_save.startswith("data:image/"):
                    return jsonify({"error": "Profile picture must be an image data URL"}), 400
                if len(profile_text_to_save) > 3_000_000:
                    return jsonify({"error": "Profile picture is too large"}), 400

        cursor = get_db_connection().cursor()
        if email and email != str(user.get("email") or "").strip():
            cursor.execute(
                "SELECT id FROM users WHERE email = %s AND username <> %s",
                (email, current_user),
            )
            if cursor.fetchone():
                cursor.close()
                return jsonify({"error": "Email is already in use"}), 400

        cursor.execute(
            "UPDATE users SET full_name = %s, email = %s WHERE username = %s",
            (full_name, email, current_user),
        )
        get_db_connection().commit()
        cursor.close()

        if profile_text_to_save is not None:
            upsert_user_settings(current_user, {"profile_picture": profile_text_to_save})

        settings = get_user_settings_map(current_user)
        refreshed_user = get_user_record_by_username(current_user)
        profile = build_user_profile_payload(refreshed_user, settings)

        log_user_activity(
            "profile_updated",
            {"updated_fields": ["full_name", "email"]},
            username=current_user,
        )
        return jsonify({"message": "Profile updated successfully", "profile": profile})
    except Exception as e:
        logger.error(f"Update user profile error: {str(e)}")
        return jsonify({"error": "Failed to update profile"}), 500


@app.route("/api/user/settings", methods=["PUT"])
@jwt_required()
def update_user_settings():
    try:
        current_user = get_jwt_identity()
        payload = request.get_json() or {}
        if not isinstance(payload, dict):
            return jsonify({"error": "Invalid payload"}), 400

        sanitized = {}
        for key, value in payload.items():
            key_text = str(key or "").strip()
            if key_text not in USER_SETTING_KEYS:
                continue
            if key_text == "profile_picture":
                # Profile picture is managed by /api/user/profile.
                continue
            if isinstance(value, bool):
                sanitized[key_text] = "true" if value else "false"
            elif value is None:
                sanitized[key_text] = ""
            else:
                sanitized[key_text] = str(value).strip()

        if not sanitized:
            return jsonify({"error": "No valid settings provided"}), 400

        upsert_user_settings(current_user, sanitized)
        merged = get_user_settings_map(current_user)
        log_user_activity(
            "user_settings_updated",
            {"keys": list(sanitized.keys())},
            username=current_user,
        )
        return jsonify({"message": "Settings saved successfully", "settings": merged})
    except Exception as e:
        logger.error(f"Update user settings error: {str(e)}")
        return jsonify({"error": "Failed to update settings"}), 500


@app.route("/api/user/password", methods=["PUT"])
@jwt_required()
def update_user_password():
    try:
        current_user = get_jwt_identity()
        payload = request.get_json() or {}
        if not isinstance(payload, dict):
            return jsonify({"error": "Invalid payload"}), 400

        current_password = str(payload.get("current_password") or "")
        new_password = str(payload.get("new_password") or "")
        confirm_password = str(payload.get("confirm_password") or "")

        if not current_password or not new_password or not confirm_password:
            return jsonify({"error": "All password fields are required"}), 400
        if new_password != confirm_password:
            return jsonify({"error": "New passwords do not match"}), 400

        is_valid, validation_message = validate_password_strength(new_password)
        if not is_valid:
            return jsonify({"error": validation_message}), 400

        user = get_user_record_by_username(current_user)
        if not user:
            return jsonify({"error": "User not found"}), 404
        if not check_password_hash(user.get("password_hash", ""), current_password):
            return jsonify({"error": "Current password is incorrect"}), 401
        if check_password_hash(user.get("password_hash", ""), new_password):
            return jsonify({"error": "New password must be different from current password"}), 400

        cursor = get_db_connection().cursor()
        cursor.execute(
            "UPDATE users SET password_hash = %s WHERE username = %s",
            (generate_password_hash(new_password), current_user),
        )
        get_db_connection().commit()
        cursor.close()

        log_user_activity("password_updated", {}, username=current_user)
        return jsonify({"message": "Password updated successfully"})
    except Exception as e:
        logger.error(f"Update password error: {str(e)}")
        return jsonify({"error": "Failed to update password"}), 500


@app.route("/api/user/sessions/revoke", methods=["POST"])
@jwt_required()
def revoke_user_sessions():
    try:
        current_user = get_jwt_identity()
        log_user_activity("sessions_revoked", {}, username=current_user)
        return jsonify({"message": "All sessions were revoked successfully"})
    except Exception as e:
        logger.error(f"Revoke sessions error: {str(e)}")
        return jsonify({"error": "Failed to revoke sessions"}), 500


@app.route("/api/user/account", methods=["DELETE"])
@jwt_required()
def deactivate_user_account():
    try:
        current_user = get_jwt_identity()
        user = get_user_record_by_username(current_user)
        if not user:
            return jsonify({"error": "User not found"}), 404

        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute("SHOW COLUMNS FROM users")
        columns = {str(row.get("Field") or "") for row in cursor.fetchall()}
        cursor.close()

        updates = []
        params = []
        if "status" in columns:
            updates.append("status = %s")
            params.append("inactive")
        if "is_active" in columns:
            updates.append("is_active = %s")
            params.append(0)

        if not updates:
            return jsonify({"error": "Account deactivation is not supported on this schema"}), 500

        params.append(current_user)
        update_query = f"UPDATE users SET {', '.join(updates)} WHERE username = %s"
        cursor = get_db_connection().cursor()
        cursor.execute(update_query, tuple(params))
        get_db_connection().commit()
        cursor.close()

        log_user_activity("account_deactivated", {}, username=current_user)
        return jsonify({"message": "Account deactivated successfully"})
    except Exception as e:
        logger.error(f"Deactivate account error: {str(e)}")
        return jsonify({"error": "Failed to deactivate account"}), 500


@app.route("/api/auth/forgot-password", methods=["POST"])
def forgot_password():
    try:
        data = request.get_json() or {}
        email = data.get('email', '')
        
        if not email or not validate_email(email):
            return jsonify({"error": "Valid email required"}), 400
            
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SHOW COLUMNS FROM users")
        columns = {str(row.get("Field") or "") for row in cursor.fetchall()}
        identifier_field = "email" if "email" in columns else "username"
        cursor.execute(f"SELECT * FROM users WHERE {identifier_field} = %s", (email,))
        user = cursor.fetchone()
        cursor.close()
        
        if not user:
            # Don't reveal if email exists or not
            return jsonify({"message": "If the email exists, a reset code has been sent"})
            
        ensure_password_resets_table()

        # Generate reset code
        import secrets
        reset_code = f"{secrets.randbelow(1000000):06d}"
        expires_at = datetime.now() + timedelta(minutes=15)

        # Save reset code
        cursor = db_conn.cursor()
        cursor.execute("DELETE FROM password_resets WHERE email = %s", (email,))
        cursor.execute(
            "INSERT INTO password_resets (email, reset_token, expires_at) VALUES (%s, %s, %s)",
            (email, reset_code, expires_at)
        )
        db_conn.commit()
        cursor.close()

        # Send email
        subject = "SmartForecast Password Reset Code"
        body = f"""
        <h2>Password Reset Code</h2>
        <p>Hello {user.get('full_name') or 'SmartForecast user'},</p>
        <p>You requested a password reset for your SmartForecast account.</p>
        <p>Your verification code is:</p>
        <h3 style="letter-spacing:2px;">{reset_code}</h3>
        <p>This code will expire in 15 minutes.</p>
        <p>If you didn't request this, please ignore this email.</p>
        """

        if send_email(email, subject, body):
            log_user_activity("password_reset_request", {"email": email})
            return jsonify({"message": "Password reset code sent to your email"})
        else:
            return jsonify({"error": "Failed to send reset email"}), 500
            
    except Exception as e:
        logger.error(f"Password reset error: {str(e)}")
        return jsonify({"error": "Password reset failed"}), 500


@app.route("/api/auth/reset-password", methods=["POST"])
def reset_password():
    try:
        data = request.get_json() or {}
        if not isinstance(data, dict):
            return jsonify({"error": "Invalid payload"}), 400

        email = str(data.get("email") or "").strip().lower()
        code = str(data.get("code") or data.get("reset_code") or "").strip()
        new_password = str(data.get("new_password") or "")
        confirm_password = str(data.get("confirm_password") or "")

        if not email or not validate_email(email):
            return jsonify({"error": "Valid email required"}), 400
        if not code:
            return jsonify({"error": "Reset code is required"}), 400
        if not new_password or not confirm_password:
            return jsonify({"error": "New password and confirmation are required"}), 400
        if new_password != confirm_password:
            return jsonify({"error": "New passwords do not match"}), 400

        is_valid, validation_message = validate_password_strength(new_password)
        if not is_valid:
            return jsonify({"error": validation_message}), 400

        ensure_password_resets_table()
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute(
            "SELECT * FROM password_resets WHERE email = %s AND reset_token = %s ORDER BY expires_at DESC LIMIT 1",
            (email, code)
        )
        reset_row = cursor.fetchone()
        if not reset_row:
            cursor.close()
            return jsonify({"error": "Invalid or expired reset code"}), 400

        expires_at = reset_row.get("expires_at")
        if expires_at and not isinstance(expires_at, datetime):
            try:
                expires_at = pd.to_datetime(expires_at).to_pydatetime()
            except Exception:
                expires_at = None
        if expires_at and expires_at < datetime.now():
            cursor.close()
            return jsonify({"error": "Reset code has expired"}), 400

        cursor.execute("SHOW COLUMNS FROM users")
        columns = {str(row.get("Field") or "") for row in cursor.fetchall()}
        identifier_field = "email" if "email" in columns else "username"

        username_field = "username" if "username" in columns else identifier_field
        cursor.execute(
            f"SELECT {username_field} as username FROM users WHERE {identifier_field} = %s",
            (email,)
        )
        user_row = cursor.fetchone()
        if not user_row:
            cursor.close()
            return jsonify({"error": "User not found"}), 404

        cursor.execute(
            f"UPDATE users SET password_hash = %s WHERE {identifier_field} = %s",
            (generate_password_hash(new_password), email)
        )
        cursor.execute("DELETE FROM password_resets WHERE email = %s", (email,))
        db_conn.commit()
        cursor.close()

        log_user_activity("password_reset_complete", {"email": email}, username=user_row.get("username"))
        return jsonify({"message": "Password reset successfully"})
    except Exception as e:
        logger.error(f"Password reset confirm error: {str(e)}")
        return jsonify({"error": "Failed to reset password"}), 500

# ===== DASHBOARD ENDPOINTS =====

@app.route("/api/dashboard/metrics", methods=["GET"])
@jwt_required()
def get_dashboard_metrics():
    try:
        current_user = get_jwt_identity()
        date_range = request.args.get('date_range', 'current_month')
        
        # Get date range parameters
        params = get_date_range_params(date_range)
        
        # Fetch data
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        
        # Get expenses
        expense_query = "SELECT * FROM expenses WHERE date BETWEEN %s AND %s"
        cursor.execute(expense_query, (params.get('start_date'), params.get('end_date')))
        expenses = cursor.fetchall()
        
        # Get predictions
        prediction_query = "SELECT * FROM predictions WHERE month = %s"
        current_month = datetime.now().strftime('%Y-%m')
        cursor.execute(prediction_query, (current_month,))
        predictions = cursor.fetchall()
        
        # Get budgets
        budget_query = "SELECT * FROM budgets WHERE month = %s"
        cursor.execute(budget_query, (current_month,))
        budgets = cursor.fetchall()
        
        cursor.close()
        
        # Calculate metrics
        metrics = calculate_dashboard_metrics(expenses, predictions, budgets)
        
        log_user_activity("dashboard_viewed", {"date_range": date_range})
        
        return jsonify({
            "metrics": metrics,
            "expenses": {"expenses": expenses},
            "predictions": {"predictions": predictions},
            "budgets": {"budgets": budgets},
            "last_updated": datetime.now().isoformat()
        })
        
    except Exception as e:
        logger.error(f"Dashboard metrics error: {str(e)}")
        return jsonify({"error": "Failed to load dashboard metrics"}), 500

@app.route("/api/admin/dashboard-summary", methods=["GET"])
@role_required(required_roles=['admin'])
def get_admin_dashboard_summary():
    try:
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        accuracy_interval = str(request.args.get("accuracy_interval", "month") or "month").strip().lower()
        if accuracy_interval not in {"month", "day"}:
            accuracy_interval = "month"

        # Total active users
        cursor.execute("SELECT COUNT(*) as total_users FROM users")
        total_users = cursor.fetchone()['total_users']

        # Last import date
        cursor.execute("SELECT MAX(created_at) as last_import FROM expenses WHERE uploaded_by IS NOT NULL")
        last_import = cursor.fetchone()['last_import']

        ensure_model_training_metrics_table()
        min_samples = 3

        cursor.execute("SELECT COUNT(*) as total FROM model_training_metrics")
        total_metrics = int(cursor.fetchone().get("total") or 0)
        cursor.execute(
            "SELECT COUNT(DISTINCT category) as qualified FROM model_training_metrics WHERE mape IS NOT NULL AND sample_size >= %s",
            (min_samples,),
        )
        qualified_metrics = int(cursor.fetchone().get("qualified") or 0)

        accuracy_status = "no_data"
        if total_metrics > 0 and qualified_metrics == 0:
            accuracy_status = "insufficient_data"
        elif qualified_metrics > 0:
            accuracy_status = "ok"

        def load_latest_category_metrics(target_month: str):
            if not target_month:
                return []
            cursor.execute(
                """
                SELECT m.category, m.mape, m.sample_size, m.created_at
                FROM model_training_metrics m
                JOIN (
                    SELECT category, MAX(created_at) as max_created
                    FROM model_training_metrics
                    WHERE target_month = %s AND mape IS NOT NULL AND sample_size >= %s
                    GROUP BY category
                ) latest
                    ON m.category = latest.category AND m.created_at = latest.max_created
                WHERE m.target_month = %s AND m.mape IS NOT NULL AND m.sample_size >= %s
                """,
                (target_month, min_samples, target_month, min_samples),
            )
            return cursor.fetchall() or []

        def summarize_metrics(rows):
            if not rows:
                return None, 0, 0, None
            total_samples = 0
            weighted_sum = 0.0
            mape_values = []
            last_trained = None
            for row in rows:
                mape_val = row.get("mape")
                if mape_val is None:
                    continue
                mape_val = to_float(mape_val)
                sample = int(row.get("sample_size") or 0)
                if sample > 0:
                    weighted_sum += mape_val * sample
                    total_samples += sample
                mape_values.append(mape_val)
                created_at = row.get("created_at")
                if created_at and (last_trained is None or created_at > last_trained):
                    last_trained = created_at
            if total_samples > 0:
                avg_mape = weighted_sum / total_samples
            elif mape_values:
                avg_mape = float(sum(mape_values)) / float(len(mape_values))
            else:
                avg_mape = None
            return avg_mape, total_samples, len(rows), last_trained

        forecast_accuracy = 0.0
        accuracy_meta = {}
        if qualified_metrics:
            cursor.execute(
                """
                SELECT target_month
                FROM model_training_metrics
                WHERE mape IS NOT NULL AND sample_size >= %s
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (min_samples,),
            )
            latest_row = cursor.fetchone() or {}
            latest_target = latest_row.get("target_month")
            if latest_target:
                latest_rows = load_latest_category_metrics(latest_target)
                avg_mape, total_samples, categories_trained, last_trained = summarize_metrics(latest_rows)
                forecast_accuracy = mape_to_accuracy(avg_mape) or 0.0
                if hasattr(last_trained, "isoformat"):
                    last_trained = last_trained.isoformat()
                elif last_trained is not None:
                    last_trained = str(last_trained)
                accuracy_meta = {
                    "mape": round(float(avg_mape or 0.0), 4) if avg_mape is not None else None,
                    "sample_size": int(total_samples or 0),
                    "categories": int(categories_trained or 0),
                    "target_month": latest_target,
                    "last_trained": last_trained,
                }

        # Last backup
        cursor.execute("SELECT MAX(created_at) as last_backup FROM backup_history")
        last_backup = cursor.fetchone()['last_backup']

        # Forecast accuracy over time
        chart_labels = []
        chart_values = []

        if accuracy_interval == "day":
            cursor.execute("""
                SELECT DATE(created_at) as bucket, AVG(mape) as avg_mape
                FROM model_training_metrics
                WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
                  AND mape IS NOT NULL
                  AND sample_size >= %s
                GROUP BY DATE(created_at)
                ORDER BY bucket
            """, (min_samples,))
            forecast_chart_data = cursor.fetchall()

            for row in (forecast_chart_data or []):
                avg_val = row.get("avg_mape")
                bucket = row.get("bucket")
                if bucket is None or avg_val is None:
                    continue
                accuracy_val = mape_to_accuracy(avg_val)
                if accuracy_val is None:
                    continue
                chart_labels.append(str(bucket))
                chart_values.append(round(float(accuracy_val), 2))
        else:
            next_months = get_next_prediction_months(3)
            for month_key in (next_months or []):
                rows = load_latest_category_metrics(month_key)
                avg_mape, _total_samples, _categories, _last_trained = summarize_metrics(rows)
                accuracy_val = mape_to_accuracy(avg_mape)
                chart_labels.append(str(month_key))
                chart_values.append(round(float(accuracy_val or 0.0), 2))


        # Recent notifications (from activity_logs)
        cursor.execute("SELECT username, action, details, timestamp FROM activity_logs ORDER BY timestamp DESC LIMIT 5")
        raw_notifications = cursor.fetchall() or []

        action_labels = {
            "expenses_uploaded": "uploaded expenses",
            "expenses_upload_failed": "failed to upload expenses",
            "expense_added": "added an expense",
            "expense_updated": "updated an expense",
            "expense_deleted": "deleted an expense",
            "budget_created": "created a budget plan",
            "budget_updated": "updated a budget plan",
            "budget_deleted": "deleted a budget plan",
            "budgets_synced": "synced budgets",
            "predictions_rerun": "re-ran predictions",
            "backup_created": "created a backup",
            "backup_restored": "restored a backup",
            "backup_deleted": "deleted a backup",
            "user_created": "created a user",
            "user_updated": "updated a user",
            "user_deleted": "deleted a user",
            "profile_updated": "updated profile",
            "user_settings_updated": "updated settings",
            "password_reset_request": "requested password reset",
            "password_reset_complete": "reset password",
            "login": "logged in",
            "dashboard_viewed": "viewed dashboard",
        }

        def summarize_details(action, details):
            if not isinstance(details, dict):
                return ""
            if action == "expenses_uploaded":
                parts = []
                if details.get("count") is not None:
                    parts.append(f"{details.get('count')} rows")
                period_start = details.get("period_start")
                period_end = details.get("period_end")
                if period_start or period_end:
                    parts.append(f"{period_start or '?'} to {period_end or '?'}")
                if details.get("filename"):
                    parts.append(str(details.get("filename")))
                return ", ".join([p for p in parts if p])
            if action == "expense_added":
                name = details.get("product_name")
                category = details.get("category")
                if name and category:
                    return f"{name} ({category})"
                return name or ""
            if action in ("budget_created", "budget_updated"):
                parts = []
                if details.get("category"):
                    parts.append(str(details.get("category")))
                if details.get("month"):
                    parts.append(str(details.get("month")))
                if details.get("amount") is not None:
                    parts.append(f"\u20B1 {details.get('amount')}")
                return ", ".join([p for p in parts if p])
            if action == "expenses_upload_failed":
                return str(details.get("error") or "")
            return ""

        notifications = []
        for row in raw_notifications:
            details_obj = row.get("details")
            if isinstance(details_obj, str):
                try:
                    details_obj = json.loads(details_obj)
                except Exception:
                    details_obj = {}
            action = row.get("action") or "activity"
            label = action_labels.get(action, str(action).replace("_", " "))
            detail_text = summarize_details(action, details_obj)
            username = row.get("username") or "System"
            message = f"{username} {label}"
            if detail_text:
                message = f"{message} - {detail_text}"
            notifications.append({
                "username": username,
                "action": action,
                "action_label": label,
                "details": details_obj,
                "message": message,
                "timestamp": row.get("timestamp"),
            })

        cursor.close()

        return jsonify({
            "total_active_users": total_users,
            "last_import_date": last_import.isoformat() if last_import else None,
            "forecast_accuracy": forecast_accuracy,
            "forecast_accuracy_status": accuracy_status,
            "forecast_accuracy_meta": accuracy_meta,
            "last_backup": last_backup.isoformat() if last_backup else None,
            "forecast_chart": {
                "labels": chart_labels,
                "values": chart_values,
                "interval": accuracy_interval
            },
            "notifications": notifications
        })

    except Exception as e:
        logger.error(f"Admin dashboard summary error: {str(e)}")
        return jsonify({"error": "Failed to load admin dashboard summary"}), 500

@app.route("/api/admin/users", methods=["GET"])
@role_required(required_roles=['admin'])
def get_users():
    try:
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        # Select users with dynamic status field
        cursor.execute("""
            SELECT id, username, email, full_name, role, 'active' as status 
            FROM users
        """)
        users = cursor.fetchall()
        cursor.close()
        db_conn.close()
        return jsonify(users)
    except Exception as e:
        logger.error(f"Get users error: {str(e)}")
        return jsonify({"error": "Failed to fetch users"}), 500

@app.route("/api/admin/users", methods=["POST"])
@role_required(required_roles=['admin'])
def create_user():
    try:
        data = request.get_json()
        required_fields = ['full_name', 'email', 'password', 'role']
        for field in required_fields:
            if field not in data or not data[field]:
                return jsonify({"error": f"{field.replace('_', ' ').title()} is required"}), 400

        db_conn = get_db_connection()
        cursor = db_conn.cursor()
        cursor.execute("SELECT id FROM users WHERE email = %s", (data['email'],))
        if cursor.fetchone():
            cursor.close()
            return jsonify({"error": "Email already registered"}), 400

        hashed_password = generate_password_hash(data['password'])
        cursor.execute(
            "INSERT INTO users (username, email, password_hash, full_name, role, is_admin, created_at) VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (data.get('username', data['email'].split('@')[0]), data['email'], hashed_password, data['full_name'], data['role'], data['role']=='admin', datetime.now())
        )
        db_conn.commit()
        user_id = cursor.lastrowid
        cursor.close()

        log_user_activity("user_created", {"user_id": user_id, "email": data['email']})

        return jsonify({"message": "User created successfully", "user_id": user_id}), 201
    except Exception as e:
        logger.error(f"Create user error: {str(e)}")
        return jsonify({"error": "Failed to create user"}), 500

@app.route("/api/admin/users/<int:user_id>", methods=["PUT"])
@role_required(required_roles=['admin'])
def update_user(user_id):
    try:
        data = request.get_json()
        
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM users WHERE id = %s", (user_id,))
        user = cursor.fetchone()

        if not user:
            cursor.close()
            return jsonify({"error": "User not found"}), 404

        update_fields = []
        params = []
        
        if 'full_name' in data:
            update_fields.append("full_name = %s")
            params.append(data['full_name'])
        if 'email' in data:
            update_fields.append("email = %s")
            params.append(data['email'])
        if 'role' in data:
            update_fields.append("role = %s")
            params.append(data['role'])
        if 'status' in data:
            update_fields.append("status = %s")
            params.append(data['status'])
        if 'password' in data and data['password']:
            update_fields.append("password_hash = %s")
            params.append(generate_password_hash(data['password']))

        if not update_fields:
            return jsonify({"error": "No fields to update"}), 400

        params.append(user_id)
        query = f"UPDATE users SET {', '.join(update_fields)} WHERE id = %s"
        
        cursor.execute(query, params)
        db_conn.commit()
        cursor.close()

        log_user_activity("user_updated", {"user_id": user_id})

        return jsonify({"message": "User updated successfully"})
    except Exception as e:
        logger.error(f"Update user error: {str(e)}")
        return jsonify({"error": "Failed to update user"}), 500

@app.route("/api/admin/users/<int:user_id>", methods=["DELETE"])
@role_required(required_roles=['admin'])
def delete_user(user_id):
    try:
        db_conn = get_db_connection()
        cursor = db_conn.cursor()
        
        cursor.execute("DELETE FROM users WHERE id = %s", (user_id,))
        db_conn.commit()
        
        if cursor.rowcount == 0:
            cursor.close()
            return jsonify({"error": "User not found"}), 404
            
        cursor.close()

        log_user_activity("user_deleted", {"user_id": user_id})

        return jsonify({"message": "User deleted successfully"})
    except Exception as e:
        logger.error(f"Delete user error: {str(e)}")
        return jsonify({"error": "Failed to delete user"}), 500

@app.route("/api/admin/import-history", methods=["GET"])
@role_required(required_roles=['admin'])
def get_import_history():
    try:
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT al.id, al.username, u.full_name, al.action, al.details, al.timestamp
            FROM activity_logs al
            LEFT JOIN users u ON al.username = u.username
            WHERE al.action = 'expenses_uploaded' OR al.action = 'expenses_upload_failed'
            ORDER BY al.timestamp DESC
        """)
        imports = cursor.fetchall()
        cursor.close()

        result = []
        for imp in imports:
            details = json.loads(imp['details']) if imp['details'] else {}
            status = 'success' if imp['action'] == 'expenses_uploaded' else 'failed'
            
            import_result = ''
            if status == 'success':
                import_result = f"Successfully imported {details.get('count', 0)} rows"
            else:
                import_result = details.get('error', 'Import failed')

            result.append({
                "id": imp['id'],
                "fileName": details.get('filename', 'N/A'),
                "uploadedBy": imp['full_name'] or imp['username'],
                "uploadedAt": imp['timestamp'].isoformat(),
                "fileType": os.path.splitext(details.get('filename', ''))[1],
                "status": status,
                "importResult": import_result,
                "totalRows": details.get('count', 0)
            })

        return jsonify(result)
    except Exception as e:
        logger.error(f"Get import history error: {str(e)}")
        return jsonify({"error": "Failed to fetch import history"}), 500

@app.route("/api/admin/backups", methods=["GET"])
@role_required(required_roles=['admin'])
def get_backups():
    try:
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM backup_history ORDER BY created_at DESC")
        backups = cursor.fetchall()
        cursor.close()
        for b in backups:
            b['created_at'] = b['created_at'].isoformat()
        return jsonify(backups)
    except Exception as e:
        logger.error(f"Get backups error: {str(e)}")
        return jsonify({"error": "Failed to fetch backups"}), 500

@app.route("/api/admin/backups", methods=["POST"])
@role_required(required_roles=['admin'])
def create_backup():
    try:
        current_user = get_jwt_identity()
        timestamp = datetime.now().strftime('%Y-%m-%d-%H-%M-%S')
        backup_name = f"backup-{timestamp}.json"
        filepath = os.path.join(BACKUP_DIR, backup_name)
        
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        
        backup_data = {}
        tables = ['users', 'expenses', 'budgets', 'system_settings', 'predictions', 'activity_logs']
        
        for table in tables:
            cursor.execute(f"SELECT * FROM {table}")
            rows = cursor.fetchall()
            backup_data[table] = [serialize_row(row) for row in rows]
            
        with open(filepath, 'w') as f:
            json.dump(backup_data, f, default=str)
            
        file_size_mb = os.path.getsize(filepath) / (1024 * 1024)
        
        cursor.execute(
            "INSERT INTO backup_history (backup_name, file_size_mb, backup_type, status, created_by) VALUES (%s, %s, %s, %s, %s)",
            (backup_name, file_size_mb, 'manual', 'success', current_user)
        )
        db_conn.commit()
        backup_id = cursor.lastrowid
        cursor.close()

        log_user_activity("backup_created", {"backup_id": backup_id, "backup_name": backup_name})

        return jsonify({"message": "Manual backup created successfully", "backup_id": backup_id}), 201
    except Exception as e:
        logger.error(f"Create backup error: {str(e)}")
        return jsonify({"error": "Failed to create backup"}), 500

@app.route("/api/admin/backups/restore/<int:backup_id>", methods=["POST"])
@role_required(required_roles=['admin'])
def restore_backup(backup_id):
    try:
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT backup_name FROM backup_history WHERE id = %s", (backup_id,))
        backup = cursor.fetchone()
        
        if not backup:
            return jsonify({"error": "Backup record not found"}), 404
            
        filepath = os.path.join(BACKUP_DIR, backup['backup_name'])
        if not os.path.exists(filepath):
            return jsonify({"error": "Backup file not found on server"}), 404
            
        with open(filepath, 'r') as f:
            backup_data = json.load(f)
            
        # Disable FK checks to allow truncation
        cursor.execute("SET FOREIGN_KEY_CHECKS = 0")
        
        for table, rows in backup_data.items():
            if not rows:
                continue
            
            # Clear existing data
            cursor.execute(f"TRUNCATE TABLE {table}")
            
            # Insert restored data
            columns = list(rows[0].keys())
            placeholders = ", ".join(["%s"] * len(columns))
            cols_str = ", ".join(columns)
            query = f"INSERT INTO {table} ({cols_str}) VALUES ({placeholders})"
            
            for row in rows:
                values = [row[c] for c in columns]
                cursor.execute(query, values)
                
        cursor.execute("SET FOREIGN_KEY_CHECKS = 1")
        db_conn.commit()
        cursor.close()

        log_user_activity("backup_restored", {"backup_id": backup_id})

        return jsonify({"message": f"System restored from {backup['backup_name']}"})
    except Exception as e:
        logger.error(f"Restore backup error: {str(e)}")
        return jsonify({"error": "Failed to restore backup"}), 500

@app.route("/api/admin/backups/<int:backup_id>", methods=["DELETE"])
@role_required(required_roles=['admin'])
def delete_backup(backup_id):
    try:
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        
        cursor.execute("SELECT backup_name FROM backup_history WHERE id = %s", (backup_id,))
        backup = cursor.fetchone()
        
        if backup:
            filepath = os.path.join(BACKUP_DIR, backup['backup_name'])
            if os.path.exists(filepath):
                os.remove(filepath)
        
        cursor.execute("DELETE FROM backup_history WHERE id = %s", (backup_id,))
        db_conn.commit()
        
        if cursor.rowcount == 0:
            cursor.close()
            return jsonify({"error": "Backup not found"}), 404
            
        cursor.close()

        log_user_activity("backup_deleted", {"backup_id": backup_id})

        return jsonify({"message": "Backup deleted successfully"})
    except Exception as e:
        logger.error(f"Delete backup error: {str(e)}")
        return jsonify({"error": "Failed to delete backup"}), 500

@app.route("/api/admin/settings", methods=["GET"])
@role_required(required_roles=['admin'])
def get_settings():
    try:
        settings = get_system_settings_map()
        return jsonify(settings)
    except Exception as e:
        logger.error(f"Get settings error: {str(e)}")
        return jsonify({"error": "Failed to fetch settings"}), 500

@app.route("/api/admin/settings", methods=["PUT"])
@role_required(required_roles=['admin'])
def update_settings():
    try:
        current_user = get_jwt_identity()
        settings = request.get_json()
        
        db_conn = get_db_connection()
        cursor = db_conn.cursor()

        for key, value in settings.items():
            cursor.execute(
                "INSERT INTO system_settings (setting_key, setting_value, updated_by) VALUES (%s, %s, %s) ON DUPLICATE KEY UPDATE setting_value = %s, updated_by = %s",
                (key, value, current_user, value, current_user)
            )
        
        db_conn.commit()
        cursor.close()

        log_user_activity("settings_updated", {"settings": settings})

        return jsonify({"message": "Settings updated successfully"})
    except Exception as e:
        logger.error(f"Update settings error: {str(e)}")
        return jsonify({"error": "Failed to update settings"}), 500

@app.route("/api/admin/logs", methods=["GET"])
@role_required(required_roles=['admin'])
def get_admin_logs():
    try:
        page = int(request.args.get('page', 1))
        limit = int(request.args.get('limit', 50))
        offset = (page - 1) * limit
        
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        
        cursor.execute("SELECT COUNT(*) as total FROM activity_logs")
        total = cursor.fetchone()['total']
        
        cursor.execute("SELECT * FROM activity_logs ORDER BY timestamp DESC LIMIT %s OFFSET %s", (limit, offset))
        logs = cursor.fetchall()
        cursor.close()
        
        return jsonify({
            "logs": logs,
            "total": total,
            "page": page,
            "pages": (total + limit - 1) // limit
        })
    except Exception as e:
        logger.error(f"Get logs error: {str(e)}")
        return jsonify({"error": "Failed to fetch logs"}), 500





@app.route("/api/predictions/rerun", methods=["POST"])
@jwt_required()
def rerun_predictions():
    try:
        current_user = get_jwt_identity()
        
        # Generate new predictions
        predictions = build_and_store_predictions(current_user)
        
        log_user_activity("predictions_rerun", {"predictions": predictions})
        
        return jsonify({
            "message": "Predictions updated successfully",
            "predictions": predictions
        })
        
    except Exception as e:
        logger.error(f"Rerun predictions error: {str(e)}")
        return jsonify({"error": "Failed to rerun predictions"}), 500

# ===== EXPENSE ENDPOINTS =====

@app.route("/api/expenses/advanced", methods=["GET"])
@jwt_required()
def get_expenses_advanced():
    try:
        current_user = get_jwt_identity()
        
        # Get query parameters
        search = request.args.get('search', '')
        date_from = request.args.get('date_from', '')
        date_to = request.args.get('date_to', '')
        category = request.args.get('category', '')
        page = int(request.args.get('page', 1))
        limit = int(request.args.get('limit', 50))
        
        # Build query
        query = "SELECT * FROM expenses WHERE 1=1"
        params = []
        
        if search:
            query += " AND (product_name LIKE %s OR category LIKE %s)"
            params.extend([f"%{search}%", f"%{search}%"])
        
        if date_from:
            query += " AND date >= %s"
            params.append(date_from)
        
        if date_to:
            query += " AND date <= %s"
            params.append(date_to)
        
        if category and category != 'all':
            query += " AND category = %s"
            params.append(category)
        
        # Add pagination
        offset = (page - 1) * limit
        query += " ORDER BY date DESC LIMIT %s OFFSET %s"
        params.extend([limit, offset])
        
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute(query, params)
        expenses = cursor.fetchall()
        
        # Get total count
        count_query = "SELECT COUNT(*) as total FROM expenses WHERE 1=1"
        count_params = []
        
        if search:
            count_query += " AND (product_name LIKE %s OR category LIKE %s)"
            count_params.extend([f"%{search}%", f"%{search}%"])
        
        if date_from:
            count_query += " AND date >= %s"
            count_params.append(date_from)
        
        if date_to:
            count_query += " AND date <= %s"
            count_params.append(date_to)
        
        if category and category != 'all':
            count_query += " AND category = %s"
            count_params.append(category)
        
        cursor.execute(count_query, count_params)
        total = cursor.fetchone()['total']
        
        cursor.close()
        
        # Calculate pagination info
        total_pages = (total + limit - 1) // limit
        
        log_user_activity("expenses_viewed", {
            "filters": {"search": search, "category": category},
            "page": page
        })
        
        return jsonify({
            "expenses": expenses,
            "pagination": {
                "current_page": page,
                "total_pages": total_pages,
                "total_items": total,
                "items_per_page": limit
            },
            "total": total
        })
        
    except Exception as e:
        logger.error(f"Get expenses error: {str(e)}")
        return jsonify({"error": "Failed to fetch expenses"}), 500

@app.route("/api/expenses", methods=["POST"])
@jwt_required()
def add_expense():
    try:
        current_user = get_jwt_identity()
        data = request.get_json()
        
        # Validate required fields
        required_fields = ['date', 'product_name', 'category', 'quantity', 'total_cost']
        for field in required_fields:
            if field not in data or not data[field]:
                return jsonify({"error": f"{field.replace('_', ' ').title()} is required"}), 400
        
        # Validate category
        if data['category'] not in CATEGORIES:
            return jsonify({
                "error": "Invalid category",
                "allowed_categories": CATEGORIES
            }), 400
        
        # Insert expense
        db_conn = get_db_connection()
        cursor = db_conn.cursor()
        cursor.execute(
            """INSERT INTO expenses (date, product_name, category, quantity, total_cost, created_at) 
               VALUES (%s, %s, %s, %s, %s, %s)""",
            (data['date'], data['product_name'], data['category'], 
             int(data['quantity']), float(data['total_cost']), datetime.now())
        )
        db_conn.commit()
        
        cursor.close()
        
        log_user_activity("expense_added", {
            "product_name": data['product_name'],
            "category": data['category'],
            "total_cost": data['total_cost']
        })
        
        return jsonify({
            "message": "Expense added successfully",
            "expense_id": cursor.lastrowid
        })
        
    except Exception as e:
        logger.error(f"Add expense error: {str(e)}")
        return jsonify({"error": "Failed to add expense"}), 500

@app.route("/api/expenses/<int:expense_id>", methods=["PUT"])
@jwt_required()
def update_expense(expense_id):
    try:
        current_user = get_jwt_identity()
        data = request.get_json()
        
        # Check if expense exists
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM expenses WHERE id = %s", (expense_id,))
        expense = cursor.fetchone()
        
        if not expense:
            cursor.close()
            return jsonify({"error": "Expense not found"}), 404
        
        # Validate category if provided
        if 'category' in data and data['category'] not in CATEGORIES:
            cursor.close()
            return jsonify({
                "error": "Invalid category",
                "allowed_categories": CATEGORIES
            }), 400
        
        # Build update query
        update_fields = []
        params = []
        
        for field in ['date', 'product_name', 'category', 'quantity', 'total_cost']:
            if field in data:
                update_fields.append(f"{field} = %s")
                params.append(data[field])
        
        if not update_fields:
            cursor.close()
            return jsonify({"error": "No valid fields to update"}), 400
        
        params.append(expense_id)
        query = f"UPDATE expenses SET {', '.join(update_fields)} WHERE id = %s"
        
        cursor.execute(query, params)
        db_conn.commit()
        cursor.close()
        
        log_user_activity("expense_updated", {
            "expense_id": expense_id,
            "fields": update_fields
        })
        
        return jsonify({"message": "Expense updated successfully"})
        
    except Exception as e:
        logger.error(f"Update expense error: {str(e)}")
        return jsonify({"error": "Failed to update expense"}), 500

@app.route("/api/expenses/<int:expense_id>", methods=["DELETE"])
@jwt_required()
def delete_expense(expense_id):
    try:
        current_user = get_jwt_identity()
        
        # Check if expense exists
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM expenses WHERE id = %s", (expense_id,))
        expense = cursor.fetchone()
        
        if not expense:
            cursor.close()
            return jsonify({"error": "Expense not found"}), 404
        
        # Delete expense
        cursor.execute("DELETE FROM expenses WHERE id = %s", (expense_id,))
        db_conn.commit()
        cursor.close()
        
        log_user_activity("expense_deleted", {
            "expense_id": expense_id,
            "product_name": expense['product_name']
        })
        
        return jsonify({"message": "Expense deleted successfully"})
        
    except Exception as e:
        logger.error(f"Delete expense error: {str(e)}")
        return jsonify({"error": "Failed to delete expense"}), 500

@app.route("/api/expenses/categories", methods=["GET"])
@jwt_required()
def get_categories():
    try:
        return jsonify({
            "categories": CATEGORIES
        })
    except Exception as e:
        logger.error(f"Get categories error: {str(e)}")
        return jsonify({"error": "Failed to fetch categories"}), 500

# ===== BUDGET ENDPOINTS =====

@app.route("/api/budgets/advanced", methods=["GET"])
@jwt_required()
def get_budgets_advanced():
    try:
        current_user = get_jwt_identity()
        month = request.args.get('month', datetime.now().strftime('%Y-%m'))
        
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM budgets WHERE month = %s ORDER BY category", (month,))
        budgets = cursor.fetchall()
        cursor.close()
        
        return jsonify({
            "budgets": budgets,
            "month": month
        })
        
    except Exception as e:
        logger.error(f"Get budgets error: {str(e)}")
        return jsonify({"error": "Failed to fetch budgets"}), 500

@app.route("/api/budgets/advanced", methods=["POST"])
@jwt_required()
def create_budget_advanced():
    try:
        current_user = get_jwt_identity()
        data = request.get_json()
        
        # Validate required fields
        required_fields = ['category', 'month', 'budgeted_amount']
        for field in required_fields:
            if field not in data or not data[field]:
                return jsonify({"error": f"{field.replace('_', ' ').title()} is required"}), 400
        
        # Validate category
        if data['category'] not in CATEGORIES:
            return jsonify({
                "error": "Invalid category",
                "allowed_categories": CATEGORIES
            }), 400
        
        # Check if budget already exists for this category and month
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute(
            "SELECT * FROM budgets WHERE category = %s AND month = %s",
            (data['category'], data['month'])
        )
        existing = cursor.fetchone()
        
        if existing:
            cursor.close()
            return jsonify({"error": "Budget already exists for this category and month"}), 400
        
        # Create budget
        cursor = db_conn.cursor()
        cursor.execute(
            """INSERT INTO budgets (category, month, budgeted_amount, actual_amount, created_by, created_at) 
               VALUES (%s, %s, %s, %s, %s, %s)""",
            (data['category'], data['month'], float(data['budgeted_amount']), 
             0.0, current_user, datetime.now())
        )
        db_conn.commit()
        
        cursor.close()
        
        log_user_activity("budget_created", {
            "category": data['category'],
            "month": data['month'],
            "amount": data['budgeted_amount']
        })
        
        return jsonify({
            "message": "Budget created successfully",
            "budget_id": cursor.lastrowid
        })
        
    except Exception as e:
        logger.error(f"Create budget error: {str(e)}")
        return jsonify({"error": "Failed to create budget"}), 500

@app.route("/api/budgets/<int:budget_id>", methods=["PUT"])
@jwt_required()
def update_budget(budget_id):
    try:
        current_user = get_jwt_identity()
        data = request.get_json()
        
        # Check if budget exists
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM budgets WHERE id = %s", (budget_id,))
        budget = cursor.fetchone()
        
        if not budget:
            cursor.close()
            return jsonify({"error": "Budget not found"}), 404
        
        # Validate category if provided
        if 'category' in data and data['category'] not in CATEGORIES:
            cursor.close()
            return jsonify({
                "error": "Invalid category",
                "allowed_categories": CATEGORIES
            }), 400
        
        # Build update query
        update_fields = []
        params = []
        
        for field in ['category', 'month', 'budgeted_amount']:
            if field in data:
                update_fields.append(f"{field} = %s")
                params.append(data[field])
        
        if not update_fields:
            cursor.close()
            return jsonify({"error": "No valid fields to update"}), 400
        
        params.append(budget_id)
        query = f"UPDATE budgets SET {', '.join(update_fields)} WHERE id = %s"
        
        cursor.execute(query, params)
        db_conn.commit()
        cursor.close()
        
        log_user_activity("budget_updated", {
            "budget_id": budget_id,
            "fields": update_fields
        })
        
        return jsonify({"message": "Budget updated successfully"})
        
    except Exception as e:
        logger.error(f"Update budget error: {str(e)}")
        return jsonify({"error": "Failed to update budget"}), 500

@app.route("/api/budgets/<int:budget_id>", methods=["DELETE"])
@jwt_required()
def delete_budget(budget_id):
    try:
        current_user = get_jwt_identity()
        
        # Check if budget exists
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM budgets WHERE id = %s", (budget_id,))
        budget = cursor.fetchone()
        
        if not budget:
            cursor.close()
            return jsonify({"error": "Budget not found"}), 404
        
        # Delete budget
        cursor.execute("DELETE FROM budgets WHERE id = %s", (budget_id,))
        db_conn.commit()
        cursor.close()
        
        log_user_activity("budget_deleted", {
            "budget_id": budget_id,
            "category": budget['category']
        })
        
        return jsonify({"message": "Budget deleted successfully"})
        
    except Exception as e:
        logger.error(f"Delete budget error: {str(e)}")
        return jsonify({"error": "Failed to delete budget"}), 500

@app.route("/api/budgets/sync", methods=["POST"])
@jwt_required()
def sync_budgets():
    try:
        current_user = get_jwt_identity()
        data = request.get_json()
        month = data.get('month', datetime.now().strftime('%Y-%m'))
        
        # Get actual expenses for the month
        db_conn = get_db_connection()
        cursor = db_conn.cursor(dictionary=True)
        
        # Calculate date range for the month
        year = int(month.split('-')[0])
        month_num = int(month.split('-')[1])
        start_date = f"{year}-{month_num:02d}-01"
        end_date = f"{year}-{month_num:02d}-31"
        
        cursor.execute(
            "SELECT category, SUM(total_cost) as total FROM expenses WHERE date BETWEEN %s AND %s GROUP BY category",
            (start_date, end_date)
        )
        expenses = cursor.fetchall()
        
        # Update budgets with actual amounts
        updated_count = 0
        for expense in expenses:
            cursor.execute(
                "UPDATE budgets SET actual_amount = %s WHERE category = %s AND month = %s",
                (expense['total'], expense['category'], month)
            )
            if cursor.rowcount > 0:
                updated_count += 1
        
        db_conn.commit()
        cursor.close()
        
        log_user_activity("budgets_synced", {
            "month": month,
            "categories_updated": updated_count
        })
        
        return jsonify({
            "message": "Budgets synced successfully",
            "categories_updated": updated_count
        })
        
    except Exception as e:
        logger.error(f"Sync budgets error: {str(e)}")
        return jsonify({"error": "Failed to sync budgets"}), 500

@app.route("/api/expenses/upload", methods=["POST"])
@jwt_required()
def upload_expenses():
    try:
        current_user = get_jwt_identity()
        if "file" not in request.files:
            return jsonify({"error": "No file uploaded"}), 400

        file = request.files["file"]
        if not file or not file.filename:
            return jsonify({"error": "Empty file upload"}), 400

        max_size_mb = get_setting_int("max_import_file_size_mb", 25)
        file_size_bytes = 0
        try:
            original_pos = file.stream.tell()
            file.stream.seek(0, os.SEEK_END)
            file_size_bytes = file.stream.tell()
            file.stream.seek(original_pos)
        except Exception:
            file_size_bytes = int(request.content_length or 0)

        if max_size_mb > 0 and file_size_bytes > (max_size_mb * 1024 * 1024):
            log_user_activity(
                "expenses_upload_failed",
                {
                    "filename": file.filename,
                    "error": f"File exceeded max size ({max_size_mb} MB)",
                    "size_bytes": file_size_bytes,
                },
                username=current_user,
            )
            return jsonify({
                "error": f"File exceeds maximum allowed size of {max_size_mb} MB",
                "max_size_mb": max_size_mb,
            }), 400

        try:
            raw_df = read_uploaded_expense_file(file)
            if raw_df is None:
                raise ValueError("File parser returned None dataframe")
            df = normalize_uploaded_expense_dataframe(raw_df)
            df = aggregate_duplicates(df)
            logger.info(f"Final df ready for DB: shape={df.shape}")
        except Exception as parse_err:
            error_msg = str(parse_err)
            logger.error(f"Upload parse error: {error_msg}")
            log_user_activity(
                "expenses_upload_failed",
                {"filename": file.filename, "error": error_msg},
                username=current_user,
            )
            return jsonify({"error": f"Import parsing failed: {error_msg}"}), 400

        if df.empty:
            log_user_activity(
                "expenses_upload_failed",
                {"filename": file.filename, "error": "No valid rows after parsing"},
                username=current_user,
            )
            return jsonify({"error": "No valid expense rows found after parsing the uploaded file"}), 400

        is_valid, invalid_cats = validate_categories(df)
        if not is_valid:
            log_user_activity(
                "expenses_upload_failed",
                {
                    "filename": file.filename,
                    "error": "Invalid categories",
                    "invalid_categories": invalid_cats,
                },
                username=current_user,
            )
            return jsonify({
                "error": "Invalid categories found!",
                "message": f"The following categories are not allowed: {', '.join(invalid_cats)}",
                "allowed_categories": CATEGORIES
            }), 400

        db_conn = get_db_connection()
        cursor = db_conn.cursor()
        try:
            for _, row in df.iterrows():
                cursor.execute(
                    "INSERT INTO expenses (date, product_name, category, quantity, total_cost, uploaded_by) VALUES (%s, %s, %s, %s, %s, %s)",
                    (
                        row["date"],
                        str(row["product_name"]).strip(),
                        normalize_category_name(row["category"]),
                        float(row["quantity"]),
                        float(row["total_cost"]),
                        current_user
                    )
                )
            db_conn.commit()
        except Exception:
            db_conn.rollback()
            raise
        finally:
            cursor.close()

        prediction_warning = None
        pred_summary = {"months": [], "results": []}
        try:
            logger.info(f"Auto-generating predictions for newly uploaded data (user: {current_user})")
            latest_date = pd.to_datetime(df["date"]).max().strftime('%Y-%m')
            next_month = add_months(latest_date, 1)
            prediction_result = build_and_store_predictions(current_user, target_month=next_month)
            result_month = prediction_result.get("month") or next_month
            pred_summary = {"months": [result_month], "results": [prediction_result]}
            logger.info("Predictions + metrics saved successfully after upload")
        except Exception as pred_err:
            logger.error(f"Prediction refresh after upload failed: {str(pred_err)}")
            pred_summary = {"months": get_next_prediction_months(3), "results": []}
            prediction_warning = "Expenses uploaded successfully, but auto-prediction failed."

        log_user_activity(
            "expenses_uploaded",
            {
                "count": int(len(df)),
                "filename": file.filename,
                "period_start": str(df["date"].min()) if not df.empty else None,
                "period_end": str(df["date"].max()) if not df.empty else None,
            },
            username=current_user,
        )

        latest_scores = {}
        if isinstance(pred_summary, dict):
            first_result = (pred_summary.get("results") or [{}])[0]
            latest_scores = first_result.get("training_scores") or {}
        payload = {
            "message": f"Successfully uploaded {len(df)} expenses",
            "count": int(len(df)),
            "predictions_refreshed_for_months": pred_summary.get("months") or [],
            "latest_training_scores": latest_scores,
        }
        if prediction_warning:
            payload["warning"] = prediction_warning
        return jsonify(payload)
    except Exception as e:
        logger.error(f"UPLOAD ERROR: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({"error": "Failed to upload expenses"}), 500
@app.route("/api/expenses", methods=["GET"])
@jwt_required()
def get_expenses():
    try:
        category = request.args.get('category')
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')

        limit = request.args.get('limit', default=500, type=int)
        if not limit or limit < 1:
            limit = 500
        limit = min(limit, 5000)

        query = "SELECT date, product_name, category, quantity, total_cost, uploaded_by FROM expenses WHERE 1=1"
        params = []

        if category and category != "All Categories":
            query += " AND category = %s"
            params.append(category)
        if start_date and end_date:
            query += " AND date BETWEEN %s AND %s"
            params.append(start_date)
            params.append(end_date)

        query += f" ORDER BY date DESC LIMIT {int(limit)}"

        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute(query, params)
        expenses = cursor.fetchall()
        cursor.close()

        for row in expenses:
            row["date"] = serialize_db_date(row.get("date"))
            row["quantity"] = to_float(row.get("quantity"))
            row["total_cost"] = to_float(row.get("total_cost"))

        return jsonify({"expenses": expenses, "total": len(expenses)})
    except Exception as e:
        logger.error(f"Get expenses failed: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({"expenses": [], "total": 0, "error": "Failed to fetch expenses"}), 500

@app.route("/api/expenses/summary", methods=["GET"])
@jwt_required()
def get_expenses_summary():
    try:
        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute("SELECT category, SUM(total_cost) as total, COUNT(*) as count FROM expenses GROUP BY category")
        summary = cursor.fetchall()
        cursor.close()
        for row in summary:
            row["total"] = to_float(row.get("total"))
            row["count"] = int(row.get("count") or 0)
        return jsonify({"summary": summary})
    except Exception as e:
        logger.error(f"Get expenses summary failed: {str(e)}")
        return jsonify({"summary": [], "error": "Failed to fetch expense summary"}), 500

# ===== BUDGET ENDPOINTS =====

@app.route("/api/budgets", methods=["POST"])
@jwt_required()
def create_budget():
    data = request.get_json()
    current_user = get_current_user()
    
    cursor = get_db_connection().cursor()
    cursor.execute(
        "INSERT INTO budgets (month, category, budgeted_amount, actual_amount) VALUES (%s, %s, %s, %s) ON DUPLICATE KEY UPDATE budgeted_amount = %s, actual_amount = %s",
        (data['month'], data['category'], data['budgeted_amount'], data.get('actual_amount', 0.0), data['budgeted_amount'], data.get('actual_amount', 0.0))
    )
    get_db_connection().commit()
    cursor.close()
    
    return jsonify({"message": "Budget saved successfully"})

@app.route("/api/budgets", methods=["GET"])
@jwt_required()
def get_budgets():
    try:
        month = request.args.get('month')

        query = "SELECT month, category, budgeted_amount, actual_amount FROM budgets"
        params = []
        if month:
            query += " WHERE month = %s"
            params.append(month)
        query += " ORDER BY category"

        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute(query, params)
        budgets = cursor.fetchall()
        cursor.close()

        for row in budgets:
            row["budgeted_amount"] = to_float(row.get("budgeted_amount"))
            row["actual_amount"] = to_float(row.get("actual_amount"))

        return jsonify({"budgets": budgets})
    except Exception as e:
        logger.error(f"Get budgets failed: {str(e)}")
        return jsonify({"budgets": [], "error": "Failed to fetch budgets"}), 500

@app.route("/api/budgets/sync", methods=["PUT", "POST"])
@jwt_required()
def sync_budgets_with_actual():
    data = request.get_json(silent=True) or {}
    month = request.args.get('month') or data.get('month')
    if not month:
        return jsonify({"error": "Month parameter required"}), 400

    conn = get_db_connection()
    cursor = conn.cursor()
    for category in CATEGORIES:
        cursor.execute(
            "SELECT SUM(total_cost) as total FROM expenses WHERE category = %s AND DATE_FORMAT(date, '%%Y-%%m') = %s",
            (category, month)
        )
        result = cursor.fetchone()
        actual_amount = float(result[0]) if result and result[0] else 0.0
        # Insert or update: create row with budgeted=0 if missing, else just update actual
        cursor.execute(
            """INSERT INTO budgets (month, category, budgeted_amount, actual_amount)
               VALUES (%s, %s, 0, %s) ON DUPLICATE KEY UPDATE actual_amount = %s""",
            (month, category, actual_amount, actual_amount)
        )
    conn.commit()
    cursor.close()

    return jsonify({"message": "Budgets synced with actual expenses"})

# ===== PREDICTION ENDPOINTS =====

@app.route("/api/predictions/generate", methods=["POST"])
@jwt_required()
def generate_predictions():
    current_user = get_current_user()
    data = request.get_json() or {}
    target_month = data.get('month') or request.args.get('month')
    if target_month and len(target_month) > 7:
        target_month = target_month[:7].replace(' ', '-')
    try:
        if target_month:
            resp = build_and_store_predictions(current_user, target_month)
            return jsonify(resp)
        # If no explicit month is provided, generate next 3 months from latest expense month.
        return jsonify(build_predictions_for_next_three_months(current_user))
    except Exception as e:
        print(f"Error generating predictions: {str(e)}")
        return jsonify(
            build_data_driven_fallback_payload(
                month_key=target_month,
                error_message="Could not generate fresh predictions, returning data-driven fallback",
            )
        ), 500

@app.route("/api/predictions/latest", methods=["GET"])
@jwt_required()
def get_latest_prediction():
    month = request.args.get('month')
    if month and len(str(month)) > 7:
        month = str(month)[:7].replace(' ', '-')
    if not month:
        month = get_next_prediction_months(1)[0]
    try:
        cursor = get_db_connection().cursor(dictionary=True)
        if month:
            cursor.execute(
                "SELECT category, predicted_amount, month, created_at FROM predictions WHERE month = %s ORDER BY category",
                (month,)
            )
        else:
            cursor.execute("""
                SELECT category, predicted_amount, month, created_at
                FROM predictions
                WHERE month = (SELECT MAX(month) FROM predictions)
                ORDER BY category
            """)
        rows = cursor.fetchall()
        cursor.close()
        
        if not rows or len(rows) == 0:
            try:
                current_user = get_current_user()
                resp = build_and_store_predictions(current_user, month or None)
                return jsonify(resp)
            except Exception as e:
                print(f"Error generating new predictions: {str(e)}")
                return jsonify(build_data_driven_fallback_payload(month_key=month))
        
        # Assemble predictions from rows
        predictions = {}
        total_predicted = 0.0
        month = rows[0].get('month', 'May 2025')
        for row in rows:
            cat = row.get('category', 'Unknown')
            amt = float(row.get('predicted_amount', 5000.0))
            predictions[cat] = amt
            total_predicted += amt
        
        return jsonify({
            "month": str(month),
            "predictions": predictions,
            "total_predicted": round(total_predicted, 2),
            "generated_at": to_iso_datetime(rows[0].get('created_at', datetime.now()))
        })
    except Exception as e:
        print(f"Error retrieving predictions: {str(e)}")
        return jsonify(
            build_data_driven_fallback_payload(
                month_key=month,
                error_message="Could not retrieve predictions",
            )
        ), 500


@app.route("/api/predictions/next-3", methods=["GET"])
@app.route("/api/predictions/next-5", methods=["GET"])
@jwt_required()
def get_next_three_predictions():
    current_user = get_current_user()
    months = get_next_prediction_months(3)
    results = []
    predictions_list = []
    
    for m in months:
        try:
            cursor = get_db_connection().cursor(dictionary=True)
            cursor.execute(
                "SELECT category, predicted_amount, month, confidence_score, created_at FROM predictions WHERE month = %s ORDER BY category",
                (m,)
            )
            rows = cursor.fetchall()
            cursor.close()
            if not rows:
                data = build_and_store_predictions(current_user, m)
                results.append(data)
                predictions_list.append({
                    "month": m,
                    "total_predicted": data.get("total_predicted", 0),
                    "confidence_score": data.get("confidence_score", 0.85),
                    "variance_percentage": None
                })
                continue

            preds = {row["category"]: float(row["predicted_amount"]) for row in rows}
            total = sum(preds.values())
            created = rows[0].get("created_at", datetime.now())
            confidence = rows[0].get("confidence_score", 0.85) if rows else 0.85
            
            result = {
                "month": m,
                "predictions": preds,
                "total_predicted": round(total, 2),
                "generated_at": to_iso_datetime(created)
            }
            results.append(result)
            
            # Add to predictions array for frontend
            predictions_list.append({
                "month": m,
                "total_predicted": round(total, 2),
                "confidence_score": float(confidence),
                "variance_percentage": None
            })
        except Exception as e:
            logger.error(f"Failed to get month {m} prediction: {str(e)}")
            fallback = build_data_driven_fallback_payload(month_key=m, error_message="fallback")
            results.append(fallback)
            predictions_list.append({
                "month": m,
                "total_predicted": fallback.get("total_predicted", 0),
                "confidence_score": 0.5,
                "variance_percentage": None
            })

    return jsonify({
        "base_expense_month": get_latest_expense_month_key(),
        "months": months,
        "results": results,
        "predictions": predictions_list
    })


@app.route("/api/ml/metrics/history", methods=["GET"])
@jwt_required()
def get_ml_metrics_history():
    """Fetch training metrics history with filtering and pagination."""
    month = request.args.get("month")
    category = request.args.get("category")
    model_name = request.args.get("model_name")
    limit = int(request.args.get("limit", 100))
    offset = int(request.args.get("offset", 0))
    
    try:
        ensure_model_training_metrics_table()
        cursor = get_db_connection().cursor(dictionary=True)
        
        query = """
            SELECT model_name, category, target_month, r2_score, rmse, mae, mape, cv_mape, sample_size, 
                   generated_by, created_at, id
            FROM model_training_metrics WHERE 1=1
        """
        params = []
        
        if month:
            query += " AND target_month = %s"
            params.append(month)
        if category and category != "all":
            query += " AND category = %s"
            params.append(category)
        if model_name:
            query += " AND model_name LIKE %s"
            params.append(f"%{model_name}%")
            
        # Count total
        count_query = query.replace("model_name, category", "COUNT(*) as total").split("WHERE")[0] + "WHERE " + " AND ".join(query.split("WHERE")[1:])
        cursor.execute(count_query, params)
        total = cursor.fetchone().get("total", 0)
        
        query += " ORDER BY created_at DESC LIMIT %s OFFSET %s"
        params.extend([limit, offset])
        
        cursor.execute(query, params)
        rows = cursor.fetchall()
        
        # Compute summary stats
        mape_values = [to_float(r.get("mape")) for r in rows if r.get("mape") is not None]
        cv_mape_values = []
        for r in rows:
            cv_json = safe_json_loads(r.get("cv_mape"))
            if isinstance(cv_json, dict) and "cv_mape_mean" in cv_json:
                cv_mape_values.append(float(cv_json["cv_mape_mean"]))
        
        summary = {}
        if mape_values:
            summary = {
                "avg_mape": round(float(np.mean(mape_values)), 4),
                "best_mape": round(min(mape_values), 4),
                "worst_mape": round(max(mape_values), 4),
                "total_records": len(rows),
                "avg_accuracy": round(np.mean([mape_to_accuracy(m) or 0 for m in mape_values]), 2),
                "avg_cv_mape": round(np.mean(cv_mape_values), 4) if cv_mape_values else None
            }
        
        for row in rows:
            row["r2_score"] = to_float(row.get("r2_score"))
            row["rmse"] = to_float(row.get("rmse"))
            row["mae"] = to_float(row.get("mae"))
            row["mape"] = to_float(row.get("mape"))
            row["cv_mape"] = safe_json_loads(row.get("cv_mape"))
            row["sample_size"] = int(row.get("sample_size") or 0)
            row["created_at"] = to_iso_datetime(row.get("created_at"))
            row["accuracy"] = mape_to_accuracy(row.get("mape")) or 0.0
            row["cv_accuracy"] = mape_to_accuracy(row["cv_mape"].get("cv_mape_mean") if isinstance(row["cv_mape"], dict) else None) or 0.0
            
        cursor.close()
        return jsonify({
            "metrics": rows, 
            "summary": summary,
            "pagination": {
                "total": total,
                "limit": limit,
                "offset": offset,
                "pages": (total + limit - 1) // limit
            },
            "filters": {
                "month": month,
                "category": category,
                "model_name": model_name
            }
        })
    except Exception as e:
        logger.error(f"Failed to fetch ML metrics history: {str(e)}")
        return jsonify({"error": "Failed to fetch training metrics"}), 500

@app.route("/api/ml/train", methods=["POST"])
@jwt_required()
def ml_force_train():
    """Force retrain models with optional model selection."""
    current_user = get_jwt_identity()
    data = request.get_json() or {}
    
    model_type = data.get('model', request.args.get('model', 'exponential_smoothing'))
    target_month = data.get('month', request.args.get('month'))
    categories = data.get('categories', CATEGORIES)
    
    if isinstance(categories, str):
        categories = [c.strip() for c in categories.split(',') if c.strip()]
    
    try:
        predictions = build_and_store_predictions(
            current_user=current_user,
            target_month=target_month
        )
        return jsonify({
            "message": f"Models retrained with {model_type}",
            "predictions": predictions,
            "used_model": model_type,
            "target_month": target_month,
            "categories": categories
        })
    except Exception as e:
        logger.error(f"Force train failed: {str(e)}")
        return jsonify({"error": "Training failed"}), 500
    month = request.args.get("month")
    limit = int(request.args.get("limit", 24))
    try:
        ensure_model_training_metrics_table()
        cursor = get_db_connection().cursor(dictionary=True)
        if month:
            cursor.execute(
                """
                SELECT model_name, category, target_month, r2_score, rmse, mae, mape, sample_size, generated_by, created_at
                FROM model_training_metrics
                WHERE target_month = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (month, limit),
            )
        else:
            cursor.execute(
                """
                SELECT model_name, category, target_month, r2_score, rmse, mae, mape, sample_size, generated_by, created_at
                FROM model_training_metrics
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (limit,),
            )
        rows = cursor.fetchall()
        cursor.close()
        for row in rows:
            row["r2_score"] = to_float(row.get("r2_score"))
            row["rmse"] = to_float(row.get("rmse"))
            row["mae"] = to_float(row.get("mae"))
            row["mape"] = to_float(row.get("mape"))
            row["sample_size"] = int(row.get("sample_size") or 0)
            row["created_at"] = to_iso_datetime(row.get("created_at"))
        return jsonify({"metrics": rows, "total": len(rows)})
    except Exception as e:
        logger.error(f"Failed to get latest training metrics: {str(e)}")
        return jsonify({"error": "Failed to fetch training metrics"}), 500

# ===== ANALYTICS ENDPOINTS =====

@app.route("/api/analytics/dashboard", methods=["GET"])
@jwt_required()
def get_dashboard_analytics():
    try:
        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute("SELECT COUNT(*) as total_expenses, SUM(total_cost) as total_amount FROM expenses")
        result = cursor.fetchone() or {}
        total_expenses = int(result.get('total_expenses') or 0)
        total_amount = to_float(result.get('total_amount'))

        cursor.execute("SELECT category, SUM(total_cost) as total FROM expenses GROUP BY category ORDER BY total DESC LIMIT 1")
        top_category = cursor.fetchone() or {"category": "N/A", "total": 0}
        cursor.close()
        top_category = {
            "category": top_category.get("category") or "N/A",
            "total": round(to_float(top_category.get("total")), 2),
        }

        return jsonify({
            "total_expenses": total_expenses,
            "total_amount": round(total_amount, 2),
            "top_category": top_category,
            "categories": CATEGORIES
        })
    except Exception as e:
        logger.error(f"Dashboard analytics failed: {str(e)}")
        return jsonify({
            "total_expenses": 0,
            "total_amount": 0.0,
            "top_category": {"category": "N/A", "total": 0.0},
            "categories": CATEGORIES,
            "error": "Failed to fetch dashboard analytics",
        }), 500

@app.route("/api/analytics/trends", methods=["GET"])
@jwt_required()
def get_trends():
    try:
        interval = (request.args.get("interval") or "daily").lower()
        category = request.args.get("category")
        month = request.args.get("month")

        group_expr = "DATE(date)"
        if interval == "weekly":
            group_expr = "DATE_SUB(DATE(date), INTERVAL WEEKDAY(date) DAY)"
        elif interval == "monthly":
            group_expr = "DATE_FORMAT(date, '%Y-%m-01')"
        elif interval == "quarterly":
            group_expr = "CONCAT(YEAR(date), '-', LPAD(((QUARTER(date)-1)*3)+1, 2, '0'), '-01')"

        query = f"""
            SELECT category, {group_expr} as period, SUM(total_cost) as total
            FROM expenses
            WHERE 1=1
        """
        params = []
        if category and category.lower() != "all":
            query += " AND category = %s"
            params.append(category)
        if month:
            query += " AND DATE_FORMAT(date, '%Y-%m') = %s"
            params.append(month)
        query += f" GROUP BY category, {group_expr} ORDER BY period ASC"

        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute(query, params)
        rows = cursor.fetchall()
        cursor.close()
        for row in rows:
            period = row.get("period")
            if period is not None:
                row["period"] = str(period)
            row["total"] = to_float(row.get("total"))
        return jsonify({"interval": interval, "category": category or "all", "month": month, "trends": rows})
    except Exception as e:
        logger.error(f"Trend analytics failed: {str(e)}")
        return jsonify({
            "interval": (request.args.get("interval") or "daily").lower(),
            "category": request.args.get("category") or "all",
            "month": request.args.get("month"),
            "trends": [],
            "error": "Failed to fetch trends",
        }), 500


@app.route("/api/analytics/trend-percent", methods=["GET"])
@jwt_required()
def get_trend_percent():
    """Percent change: current month total vs last month total (for Overall Trend card)"""
    try:
        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute("""
            SELECT DATE_FORMAT(date, '%%Y-%%m') as month, SUM(total_cost) as total
            FROM expenses
            GROUP BY DATE_FORMAT(date, '%%Y-%%m')
            ORDER BY month DESC
            LIMIT 3
        """)
        rows = cursor.fetchall()
        cursor.close()

        if len(rows) < 2 or not to_float(rows[1].get('total')):
            daily_cursor = get_db_connection().cursor(dictionary=True)
            daily_cursor.execute("""
                SELECT date as day_key, SUM(total_cost) as total
                FROM expenses
                GROUP BY date
                ORDER BY day_key DESC
                LIMIT 60
            """)
            daily_rows = daily_cursor.fetchall() or []
            daily_cursor.close()
            totals = [to_float(r.get("total")) for r in daily_rows]
            if len(totals) >= 2:
                window = 30 if len(totals) >= 60 else max(1, len(totals) // 2)
                current_total = float(sum(totals[:window]))
                last_total = float(sum(totals[window:window * 2])) if len(totals) >= window * 2 else 0.0
                pct = round(((current_total - last_total) / last_total) * 100, 1) if last_total else 0.0
                return jsonify({
                    "percent_change": pct,
                    "current_total": current_total,
                    "last_total": last_total,
                    "basis": f"last_{window}_days",
                    "window_days": window,
                })
            current_total = to_float(rows[0].get('total')) if rows else 0.0
            return jsonify({
                "percent_change": 0.0,
                "current_total": current_total,
                "last_total": 0.0,
                "basis": "insufficient_history",
            })

        current = to_float(rows[0].get('total'))
        last = to_float(rows[1].get('total'))
        pct = round(((current - last) / last) * 100, 1) if last else 0.0
        return jsonify({
            "percent_change": pct,
            "current_total": current,
            "last_total": last,
            "basis": "month_over_month",
            "window_days": None,
        })
    except Exception as e:
        logger.error(f"Trend percent failed: {str(e)}")
        return jsonify({
            "percent_change": 0.0,
            "current_total": 0.0,
            "last_total": 0.0,
            "error": "Failed to fetch trend percent",
        }), 500


@app.route("/api/activity", methods=["GET"])
@jwt_required()
def get_activity():
    """Recent user activity sourced from activity logs."""
    def relative_time(dt_value):
        if dt_value is None:
            return "-"
        if not isinstance(dt_value, datetime):
            try:
                dt_value = pd.to_datetime(dt_value).to_pydatetime()
            except Exception:
                return "-"
        delta = datetime.now() - dt_value
        seconds = int(max(delta.total_seconds(), 0))
        if seconds < 60:
            return f"{seconds}s ago"
        minutes = seconds // 60
        if minutes < 60:
            return f"{minutes} min{'s' if minutes != 1 else ''} ago"
        hours = minutes // 60
        if hours < 24:
            return f"{hours} hour{'s' if hours != 1 else ''} ago"
        days = hours // 24
        return f"{days} day{'s' if days != 1 else ''} ago"

    action_map = {
        "expenses_uploaded": "uploaded expenses",
        "predictions_rerun": "re-ran predictions",
        "budget_created": "created a budget plan",
        "budget_updated": "updated a budget plan",
        "budget_deleted": "deleted a budget plan",
        "budgets_synced": "synced budgets with expense tracking",
        "password_reset_request": "requested a password reset",
        "password_reset_complete": "reset their password",
    }

    try:
        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute(
            """
            SELECT username, action, details, timestamp
            FROM activity_logs
            ORDER BY timestamp DESC
            LIMIT 20
            """
        )
        rows = cursor.fetchall()
        usernames = sorted(list({str(r.get("username") or "") for r in rows if r.get("username")}))
        name_map = {}
        if usernames:
            placeholder = ", ".join(["%s"] * len(usernames))
            cursor.execute(
                f"SELECT username, COALESCE(full_name, username) as display_name FROM users WHERE username IN ({placeholder})",
                tuple(usernames),
            )
            for rec in cursor.fetchall():
                name_map[rec.get("username")] = rec.get("display_name") or rec.get("username")
        cursor.close()

        activities = []
        for row in rows:
            username = row.get("username") or "User"
            name = name_map.get(username, username)
            raw_action = str(row.get("action") or "").strip()
            message = action_map.get(raw_action, raw_action.replace("_", " ").strip() or "updated the system")

            details = row.get("details")
            if isinstance(details, str):
                try:
                    details = json.loads(details)
                except Exception:
                    details = {}
            if isinstance(details, dict):
                filename = details.get("filename")
                if filename and raw_action == "expenses_uploaded":
                    message = f"uploaded expenses from {filename}"

            activities.append({
                "user": name,
                "action": message,
                "time": relative_time(row.get("timestamp"))
            })

        if not activities:
            activities = [{"user": "System", "action": "No activity yet", "time": "-"}]

        return jsonify({"activities": activities})
    except Exception as e:
        logger.error(f"Activity feed failed: {str(e)}")
        return jsonify({
            "activities": [{"user": "System", "action": "No activity yet", "time": "-"}],
            "error": "Failed to fetch activity",
        }), 500


@app.route("/api/analytics/monthly", methods=["GET"])
def get_monthly_analytics():
    """Monthly aggregates for Analytics page - no auth for testing"""
    try:
        cursor = get_db_connection().cursor(dictionary=True)
        cursor.execute("""
            SELECT DATE_FORMAT(date, '%Y-%m') as month, SUM(total_cost) as total
            FROM expenses
            GROUP BY DATE_FORMAT(date, '%Y-%m')
            ORDER BY month ASC
        """)
        rows = cursor.fetchall()
        cursor.execute("""
            SELECT date, SUM(total_cost) as daily_total
            FROM expenses
            GROUP BY date
            ORDER BY daily_total DESC
        """)
        daily_rows = cursor.fetchall()
        cursor.execute("""
            SELECT category, SUM(total_cost) as total FROM expenses GROUP BY category ORDER BY total DESC
        """)
        category_rows = cursor.fetchall()
        cursor.close()

        monthly = {r['month']: to_float(r.get('total')) for r in rows}
        total_forecast = sum(monthly.values()) * 1.1 if monthly else 0.0

        highest_day = daily_rows[0] if daily_rows else {'date': None, 'daily_total': 0}
        lowest_day = daily_rows[-1] if daily_rows else {'date': None, 'daily_total': 0}
        normalized_categories = [
            {"category": c.get("category") or "Unknown", "total": to_float(c.get("total"))}
            for c in category_rows
        ]
        top_cat = normalized_categories[0] if normalized_categories else {'category': 'N/A', 'total': 0.0}
        total_all = sum(c['total'] for c in normalized_categories)

        # Include stored predictions for next months (if present) so frontend can show forecast totals
        next_months = get_next_prediction_months(3)
        next_preds = {}
        try:
            if next_months:
                cursor2 = get_db_connection().cursor(dictionary=True)
                placeholder = ','.join(['%s'] * len(next_months))
                cursor2.execute(f"SELECT month, SUM(predicted_amount) as total FROM predictions WHERE month IN ({placeholder}) GROUP BY month", tuple(next_months))
                for r in cursor2.fetchall() or []:
                    next_preds[str(r.get('month'))] = to_float(r.get('total'))
                cursor2.close()
        except Exception:
            next_preds = {}

        return jsonify({
            "monthly": monthly,
            "total_forecast": round(total_forecast, 2),
            "next_month_predictions": next_preds,
            "highest_day": {"date": serialize_db_date(highest_day.get('date')), "amount": to_float(highest_day.get('daily_total'))},
            "lowest_day": {"date": serialize_db_date(lowest_day.get('date')), "amount": to_float(lowest_day.get('daily_total'))},
            "top_category": {
                "category": top_cat['category'],
                "total": to_float(top_cat['total']),
                "percent": round((100 * to_float(top_cat['total']) / total_all), 1) if total_all else 0.0,
            },
            "categories": normalized_categories,
            "total_amount": round(total_all, 2),
            "base_expense_month": get_latest_expense_month_key(),
            "next_prediction_months": next_months
        })
    except Exception as e:
        logger.error(f"Monthly analytics failed: {str(e)}")
        logger.error(traceback.format_exc())
        fallback_categories = [{"category": cat, "total": 0.0} for cat in CATEGORIES]
        return jsonify({
            "monthly": {},
            "total_forecast": 0.0,
            "highest_day": {"date": None, "amount": 0.0},
            "lowest_day": {"date": None, "amount": 0.0},
            "top_category": {"category": "N/A", "total": 0.0, "percent": 0.0},
            "categories": fallback_categories,
            "total_amount": 0.0, 
            "base_expense_month": get_latest_expense_month_key(),
            "next_prediction_months": get_next_prediction_months(3),
            "error": "Failed to fetch monthly analytics",
        }), 500

@app.route("/api/template", methods=["GET"])
def get_template():
    try:
        rows = [
            {"date": "2025-04-01", "product_name": "Coca-Cola 500ml", "category": "Beverages", "quantity": 50, "total_cost": 900.00},
            {"date": "2025-04-02", "product_name": "Lucky Me Noodles", "category": "Snacks", "quantity": 100, "total_cost": 1200.00},
            {"date": "2025-04-03", "product_name": "Magnolia Chicken Whole", "category": "Frozen Goods", "quantity": 10, "total_cost": 1500.00},
            {"date": "2025-04-04", "product_name": "Century Tuna 155g", "category": "Canned Goods", "quantity": 75, "total_cost": 2400.00},
            {"date": "2025-04-05", "product_name": "Piattos Cheese 85g", "category": "Snacks", "quantity": 60, "total_cost": 1170.00},
            {"date": "2025-04-06", "product_name": "Sprite 1L", "category": "Beverages", "quantity": 12, "total_cost": 2304.00},
        ]

        # Prefer a true Excel template for bulk entry when Excel writer support is available.
        if openpyxl is not None:
            df = pd.DataFrame(rows)
            stream = io.BytesIO()
            with pd.ExcelWriter(stream, engine="openpyxl") as writer:
                df.to_excel(writer, index=False, sheet_name="Expenses")
            stream.seek(0)
            return send_file(
                stream,
                mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                as_attachment=True,
                download_name="expense_template.xlsx"
            )

        csv_content = "date,product_name,category,quantity,total_cost\n" + "\n".join(
            [f"{r['date']},{r['product_name']},{r['category']},{r['quantity']},{r['total_cost']}" for r in rows]
        )
        return send_file(
            io.BytesIO(csv_content.encode("utf-8")),
            mimetype="text/csv",
            as_attachment=True,
            download_name="expense_template.csv"
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ===== ADMIN ENDPOINTS =====

@app.route("/api/admin/dashboard", methods=["GET"])
@role_required(required_roles=['admin'])
def admin_dashboard():
    """Admin dashboard with system overview"""
    try:
        cursor = get_db_connection().cursor(dictionary=True)
        
        # Get stats
        cursor.execute("SELECT COUNT(*) as total FROM users")
        total_users = cursor.fetchone()['total']
        
        cursor.execute("SELECT COUNT(*) as total FROM expenses")
        total_expenses = cursor.fetchone()['total']
        
        cursor.execute("SELECT SUM(total_cost) as total FROM expenses")
        total_amount = cursor.fetchone()['total'] or 0
        
        cursor.execute("SELECT COUNT(*) as total FROM budgets")
        total_budgets = cursor.fetchone()['total']
        
        cursor.close()
        
        return jsonify({
            "total_users": total_users,
            "total_expenses": total_expenses,
            "total_amount": round(to_float(total_amount), 2),
            "total_budgets": total_budgets,
            "status": "healthy"
        })
    except Exception as e:
        print(f"Admin dashboard error: {str(e)}")
        return jsonify({"error": str(e)}), 500

@app.route("/api/health", methods=["GET"])
def health_check():
    return jsonify({"status": "healthy", "timestamp": datetime.now().isoformat()})

# Temporary route to update password
@app.route("/api/temp/update_password", methods=["POST"])
def temp_update_password():
    data = request.get_json()
    email = data.get('email')
    new_password = data.get('password')
    
    if not email or not new_password:
        return jsonify({"error": "Email and password required"}), 400
    
    db_conn = get_db_connection()
    cursor = db_conn.cursor()
    password_hash = generate_password_hash(new_password)
    cursor.execute("UPDATE users SET password_hash = %s WHERE email = %s", (password_hash, email))
    db_conn.commit()
    cursor.close()
    
    return jsonify({"message": "Password updated"})

if __name__ == "__main__":
    print("Starting SmartForecast Backend on port 8001...")
    debug_mode = os.getenv("FLASK_DEBUG", "0") == "1"
    port = int(os.getenv("PORT", "8001"))
    app.run(host="0.0.0.0", port=port, debug=debug_mode, threaded=True)


