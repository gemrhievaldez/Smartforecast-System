# SMARTFORECAST System Architecture & Data Flows

## SYSTEM ARCHITECTURE DIAGRAM

```
┌─────────────────────────────────────────────────────────────────┐
│                         SMARTFORECAST SYSTEM                     │
└─────────────────────────────────────────────────────────────────┘

                          FRONTEND LAYER
┌────────────────────────────────────────────────────────────────┐
│  HTML Pages (9 user + 8 admin)                                 │
│  ├─ Login.html, Register.html, Forgot_password.html            │
│  ├─ Analytics.html, Expense_tracking.html, Budget_monitoring   │
│  ├─ admin_dashboard.html, Users_Management.html, etc.          │
│  │                                                               │
│  └─ data-service.js (API Client)  ⚠️ HARDCODED :8001           │
│     ├─ request() - HTTP with retry (2 times)                   │
│     └─ 20+ API wrapper methods                                  │
│                                                                  │
│  JavaScript Controllers                                         │
│  ├─ dashboard-full.js ⚠️ Fragile month logic                   │
│  ├─ Analytics.js (trend charts)                                │
│  ├─ Expense_tracking.js (CRUD forms)                           │
│  └─ user_management.js ❌ BROKEN (can't list users)            │
└────────────────────────────────────────────────────────────────┘
                           ↓↑
                    HTTPS/WebSocket
                   (Hardcoded localhost:8001)
                           ↓↑
                          BACKEND LAYER
┌────────────────────────────────────────────────────────────────┐
│  Flask API Server (port 8001)  backend/server.py (4,250 lines) │
│                                                                  │
│  Security Layer                                                 │
│  ├─ JWT Authentication ✅ Working                              │
│  ├─ Role-based Access: @role_required decorator                │
│  │  (admin, owner, staff)                                      │
│  └─ Password hashing: scrypt ✅ Strong                         │
│                                                                  │
│  Authentication Endpoints (5)                                   │
│  ├─ POST /api/auth/register ✅                                 │
│  ├─ POST /api/auth/login ✅                                    │
│  ├─ POST /api/auth/refresh ✅                                  │
│  ├─ POST /api/auth/forgot-password ❌ Email broken             │
│  └─ POST /api/auth/reset-password ❌ Flow broken               │
│                                                                  │
│  Expense Management (8)                                         │
│  ├─ GET/POST/PUT/DELETE /api/expenses ✅                       │
│  ├─ POST /api/expenses/upload ⚠️ Incomplete validation         │
│  └─ GET /api/expenses/advanced ✅                              │
│                                                                  │
│  Budget Management (6)                                          │
│  ├─ GET/POST/PUT/DELETE /api/budgets ✅                        │
│  ├─ POST /api/budgets/sync ⚠️ Work but confusing               │
│  └─ GET /api/budgets/advanced ✅                               │
│                                                                  │
│  Predictions & ML (7) ⚠️ LSTM has date bug                     │
│  ├─ GET /api/predictions/latest ✅                             │
│  ├─ GET /api/predictions/next-3 ✅                             │
│  ├─ POST /api/predictions/generate ⚠️ LSTM issues              │
│  ├─ POST /api/predictions/rerun ⚠️                             │
│  ├─ GET /api/ml/metrics/history ⚠️ No model version           │
│  └─ POST /api/ml/train ⚠️                                      │
│                                                                  │
│  Analytics (6)                                                  │
│  ├─ GET /api/analytics/dashboard ✅                            │
│  ├─ GET /api/analytics/trends ✅                               │
│  ├─ GET /api/analytics/monthly ✅                              │
│  ├─ GET /api/activity ✅                                       │
│  └─ GET /api/analytics/trend-percent ✅                        │
│                                                                  │
│  Admin Management (13) ❌ USERS BROKEN                         │
│  ├─ GET /api/admin/users ❌ Unknown column 'status'            │
│  ├─ POST/PUT/DELETE /api/admin/users ❌ Dependent on above     │
│  ├─ GET/POST /api/admin/backups ✅                             │
│  ├─ GET /api/admin/settings ✅                                 │
│  ├─ GET /api/admin/logs ✅                                     │
│  └─ GET /api/admin/dashboard ⚠️ Missing analytics              │
│                                                                  │
│  Support Functions (Helper methods)                            │
│  ├─ Email service ❌ Not configured (no SMTP)                  │
│  ├─ Logging ✅ Activity logs working                            │
│  ├─ Validation ✅ Input validation present                     │
│  └─ Error handling ⚠️ Some silent failures                     │
└────────────────────────────────────────────────────────────────┘
                           ↓↑
                    MySQL Connector
                    (Connection pooling)
                           ↓↑
                       DATABASE LAYER
┌────────────────────────────────────────────────────────────────┐
│  MySQL 8.0.45  smartforecast database                          │
│                                                                  │
│  Core Tables:                                                   │
│  ├─ users (3 records) ❌ Missing 'status' column               │
│  │  └─ Fields: id, username, email, password_hash,             │
│  │     full_name, role, is_active, last_login, created_at      │
│  │                                                               │
│  ├─ expenses (110 records) ⚠️ No FK constraints                │
│  │  └─ Fields: id, date, product_name, category, quantity,     │
│  │     total_cost, created_by, imported_at, updated_at         │
│  │                                                               │
│  ├─ budgets (86 records)                                        │
│  │  └─ Fields: id, month, category, budgeted_amount,           │
│  │     created_by, created_at, updated_at                      │
│  │                                                               │
│  ML & Prediction Tables:                                        │
│  ├─ predictions (21 records) ⚠️ No model_version tracking      │
│  │  └─ Fields: id, category, predicted_amount, month,          │
│  │     confidence_score (hardcoded 0.85), created_by           │
│  │                                                               │
│  ├─ model_training_metrics (180 records)                       │
│  │  └─ Fields: model_name, category, target_month,             │
│  │     r2_score, rmse, mae, mape, sample_size, created_at      │
│  │                                                               │
│  Admin & Settings:                                              │
│  ├─ user_settings (1 record)                                    │
│  ├─ system_settings (13 records) ✅ But 2FA not enforced       │
│  ├─ password_resets ❌ Created but never used                  │
│  ├─ activity_logs (53 records) ✅                              │
│  └─ backup_history (0 records) ✅ Implemented                  │
│                                                                  │
│  Performance Issues:                                            │
│  ├─ ⚠️ Missing indexes on: category, date, target_month       │
│  ├─ ⚠️ No pagination on list queries                          │
│  └─ ⚠️ No foreign key constraints (data integrity risk)       │
└────────────────────────────────────────────────────────────────┘

                       MACHINE LEARNING LAYER
┌────────────────────────────────────────────────────────────────┐
│  ML Pipeline (Integrated in Flask app)                         │
│                                                                  │
│  improved_forecasting.py (Production Pipeline)                │
│  ├─ get_category_daily_series() ✅                             │
│  │  └─ Fetches daily expense totals per category               │
│  │                                                               │
│  ├─ improved_forecast_pipeline() ⚠️ Works but has issues      │
│  │  ├─ For each category:                                      │
│  │  │  ├─ Get historical data (daily series)                   │
│  │  │  ├─ Check minimum 30 days ⚠️ Too low                    │
│  │  │  ├─ Call train_lstm() ❌ DATE BUG                        │
│  │  │  ├─ Generate monthly forecast                            │
│  │  │  └─ Store predictions + metrics to DB                    │
│  │  └─ Return monthly totals                                    │
│  │                                                               │
│  └─ Features: log_cost, lag1, lag3, quantity, weekend          │
│                                                                  │
│  lstm_model.py (Neural Network)  ❌ HAS DATE BUG               │
│  ├─ LSTMModel Class ✅ Architecture is good                    │
│  │  └─ Bi-LSTM with 3 layers, 128 hidden units                 │
│  │     Input: 5 features → Output: 1 (next day cost)           │
│  │                                                               │
│  ├─ prepare_sequences() ❌ BUG ON LINE 57!                     │
│  │  ├─ Creates lookback window of 21 days                      │
│  │  ├─ BUG: dates = pd.date_range(start='2025-01-01', ...) ❌ │
│  │  │   └─ HARDCODED 2025-01-01 instead of actual data dates! │
│  │  │   └─ Causes weekend feature to be WRONG!                 │
│  │  ├─ Scales features with MinMaxScaler                       │
│  │  └─ Returns X, y, scaler tuples                             │
│  │                                                               │
│  ├─ compute_mape() ✅ Safe MAPE calculation                    │
│  │  └─ Handles division by zero                                │
│  │                                                               │
│  ├─ cross_validate_lstm() ⚠️ Small validation sets            │
│  │  └─ TimeSeriesSplit with 5 folds                            │
│  │     └─ Can create very small test sets                      │
│  │                                                               │
│  └─ train_lstm() ✅ Main training function                     │
│     ├─ 100 epochs max                                           │
│     ├─ Early stopping (patience=15)                             │
│     ├─ LR scheduler (ReduceLROnPlateau)                         │
│     └─ Returns forecast + metrics dict                         │
│                                                                  │
│  Fallback Models (if LSTM fails):                              │
│  ├─ ExponentialSmoothing (Holt-Winters) ⚠️ Fails on small data│
│  ├─ Linear Regression (statsmodels)  [optional]                │
│  └─ Moving Average + Drift [guaranteed to work]                │
│                                                                  │
│  Model Selection Logic:                                         │
│  1. Try LSTM → If fails                                         │
│  2. Try ExponentialSmoothing → If fails                        │
│  3. Try Linear Regression → If fails                           │
│  4. Use Moving Average + Drift (always works)                  │
│     ⚠️ ISSUE: No logging of which model was actually used!     │
└────────────────────────────────────────────────────────────────┘
```

---

## DATA FLOW #1: Expense Upload → Prediction

```
User (Browser)
    ↓ [Upload CSV/Excel file]
    ↓
Frontend: Expense_tracking.html
    ↓ Calculate file size ✅
    ↓
DataService.uploadExpenses(file)
    ├─ POST to /api/expenses/upload
    └─ With form-data (multipart/form-data)
    ↓
Backend: server.py:3274
    │
    ├─ Check file size (max 25MB) ✅
    │
    ├─ read_uploaded_expense_file() ⚠️
    │  ├─ If .xlsx try openpyxl (❌ may fail silently)
    │  ├─ If .csv use pd.read_csv()
    │  └─ Extract columns: date, product, category, qty, cost
    │
    ├─ normalize_uploaded_expense_dataframe() ✅
    │  ├─ Validate categories (must be in allowed list)
    │  ├─ Parse dates (multiple formats supported)
    │  ├─ Parse amounts (remove currency symbols)
    │  └─ Deduplicate entries
    │
    ├─ INSERT INTO expenses (DB)
    │  └─ ❌ No constraint checking - duplicate quantities OK
    │
    ├─ Log activity ✅
    │  └─ INSERT INTO activity_logs
    │
    └─ Response: {count: N, months: [list]}
    ↓
Frontend displays success/error ✅
    ↓
[User views expenses]
    ↓
GET /api/expenses (server.py:3418)
    ├─ ⚠️ No pagination - returns ALL expenses
    ├─ SQL: SELECT * FROM expenses ORDER BY date DESC
    └─ ⚠️ No index on date - full table scan!
    ↓
DataService.getExpenses()
    ↓
Frontend renders expense table
    ├─ Chart.js area chart
    ├─ Category breakdown
    └─ Summary statistics
    ↓
[User triggers forecast]
    ↓
POST /api/predictions/generate (server.py:3551)
    │
    ├─ improved_forecast_pipeline()
    │  ├─ For each category (Beverages, Frozen Goods, etc.):
    │  │
    │  ├─ get_category_daily_series() ✅
    │  │  └─ SELECT SUM(total_cost), AVG(quantity) by date
    │  │     FROM expenses WHERE category=?
    │  │     ⚠️ No index on category
    │  │
    │  ├─ Check len(costs) >= 30 ⚠️ Too low threshold
    │  │
    │  ├─ train_lstm() ❌ HAS BUG!
    │  │  ├─ prepare_sequences()
    │  │  │  └─ dates = pd.date_range('2025-01-01', ...) ❌ WRONG!
    │  │  │     └─ Creates features for 2025 instead of actual date
    │  │  │        → Weekend indicators WRONG
    │  │  │        → Systematic forecast bias
    │  │  │
    │  │  ├─ train_lstm() with 100 epochs
    │  │  │  └─ Model learns to predict tomorrow's cost
    │  │  │
    │  │  └─ Return forecast (first 30 days summed for month)
    │  │
    │  ├─ INSERT INTO predictions (DB) ✅
    │  │  └─ month, category, predicted_amount, confidence_score (0.85)
    │  │
    │  └─ INSERT INTO model_training_metrics (DB) ⚠️
    │     └─ model_name, r2, rmse, mape, but NO model_version!
    │
    └─ Response: {predictions: [...], metrics: {...}}
    ↓
DataService.getPredictions()
    ↓
Frontend: dashboard-full.js
    │
    ├─ selectedForecastMonth() ⚠️ Complex logic
    │  └─ Can override selected month with addMonths() logic
    │  └─ Risk of showing wrong month
    │
    ├─ buildChartState()
    │  ├─ Actual series: last 2 months actual expenses
    │  └─ Forecast series: next month prediction
    │
    └─ renderAreaChart() ✅
       └─ Chart.js line chart with actual vs predicted
    ↓
Frontend displays:
├─ Area chart (historical + forecast)
├─ Summary cards (total, highest day, top category)
└─ Key insight (% change from last month to forecast)

❌ ISSUES IN THIS FLOW:
1. File upload error silent on openpyxl missing
2. LSTM uses wrong dates → forecasts systematically wrong
3. No indication which model (LSTM vs fallback) produced forecast
4. Hardcoded month logic could show wrong month
5. Confidence score always 0.85, not calculated
6. Database queries not indexed → slow with 10,000+ records
```

---

## DATA FLOW #2: User Management (BROKEN)

```
Admin User (Browser)
    ↓ [Click Users Management]
    ↓
Frontend: admin/html/Users_Management.html
    ↓
JavaScript: admin/js/user_management.js
    │
    └─ DataService request...
    ↓
GET /api/admin/users (server.py:2421)
    │
    └─ SQL: SELECT id, username, email, full_name, role, status FROM users
       ↓
       ❌ ERROR: Unknown column 'status' in 'field list'!
       
       users table has:
       - id, username, email, password_hash, full_name
       - role, is_active, last_login, created_at, updated_at
       
       But NOT: status

ERROR 1054 returned to frontend
    ↓
Frontend receives error
    ├─ No special handling
    └─ Table remains blank
    ↓
User sees:
├─ "Error loading users" or no data
├─ Cannot create users
├─ Cannot edit users  
└─ Cannot delete users

❌ SOLUTION:
ALTER TABLE users ADD status VARCHAR(32) DEFAULT 'active';
OR
Change SQL query to use `is_active` instead of `status`
```

---

## DATA FLOW #3: Password Reset (BROKEN)

```
User (Browser)
    ↓ [Forgotten password]
    ↓
Frontend: Forgot_password.html
    ↓ Enter email address
    ↓
POST /api/auth/forgot-password (server.py:1972)
    │
    ├─ Find user by email
    │  └─ SELECT * FROM users WHERE email = ?
    │
    ├─ Generate reset token
    │  └─ bcrypt or random hash
    │
    ├─ Try to INSERT into password_resets table ✅
    │  └─ EXISTS but never queried!
    │
    ├─ Try to send email ❌ FAILS
    │  └─ send_email(to_email, subject, body)
    │     ├─ EMAIL_USER = "" (empty, from .env)
    │     ├─ EMAIL_PASSWORD = "" (empty)
    │     ├─ SMTP login fails
    │     └─ Function returns silently (no error thrown)
    │
    └─ Response: {message: "Check your email"}

User receives NO email ❌
    ↓
User waits 30 minutes...no email arrives
    ↓
User calls support: "Password reset doesn't work!"

IF user somehow gets reset link:
    POST /api/auth/reset-password (server.py:2034)
    │
    ├─ Receive reset_token, new_password
    │
    ├─ Lookup token in password_resets table ⚠️
    │  └─ Table exists but never properly maintained
    │
    ├─ Check token expiration ⚠️
    │  └─ No clear expiration logic
    │
    └─ Update user password ✅
       └─ Hash and store

❌ ISSUES:
1. Email service not configured (no SMTP credentials in .env)
2. No actual email sent to user - silent failure
3. No clear token generation/storage/validation
4. No token expiration checking
5. Password reset feature completely broken in production

✅ SOLUTION:
1. Create .env file with:
   EMAIL_USER=your-gmail@gmail.com
   EMAIL_PASSWORD=your-app-password
   
2. Fix reset-password flow:
   - Properly validate token exists
   - Check token not expired (< 24 hours)
   - Delete token after use
   - Log reset events
```

---

## SYSTEM STATUS SUMMARY

```
Component              Status    Health     Issues
─────────────────────────────────────────────────────
Frontend Framework     ✅ Good   80%        Hardcoded URLs, no validation
Backend API           ✅ Good   70%        Missing email, SQL bugs
Database             ❌ Bad    60%        Missing columns, no constraints
ML Pipeline          ⚠️ Fair   50%        Date bug, insufficient data handling
Authentication       ✅ Good   90%        Works but password reset broken
User Management      ❌ Bad    0%         Can't list users (SQL error)
Admin Features       ❌ Bad    20%        Broken user management
Email Service        ❌ Bad    0%         Not configured
Expense Import       ⚠️ Fair   70%        Error handling incomplete
Analytics           ✅ Good   85%        Works, month logic fragile
Testing             ❌ Bad    30%        No unit tests, missing coverage
Logging             ✅ Good   95%        Activity logs working
Backup/Restore      ✅ Good   80%        Implemented, not tested

OVERALL: 75% Functional (Most core features work)
         3 Critical blockers prevent production use
```

---

## CODE QUALITY METRICS

```
Backend (Python)
├─ Lines of code: ~4,250
├─ Functions: ~50 helper + 57 API endpoints
├─ Error handling: Partial (some silent failures)
├─ Input validation: Good (most fields validated)
├─ Tests: Poor (manual only, no unit tests)
└─ Documentation: Minimal (no docstrings on many functions)

Frontend (JavaScript)
├─ Lines of code: ~2,000 (JavaScript)
├─ Architecture: IIFE modules (good encapsulation)
├─ Error handling: Basic (errors logged to console)
├─ Input validation: Missing (trust backend)
├─ Tests: None (no frontend tests)
└─ Documentation: Minimal (comments sparse)

Database (MySQL)
├─ Tables: 10 (well-organized)
├─ Relationships: Missing (no foreign keys)
├─ Normalizations: Good (3NF mostly)
├─ Indexes: Missing (critical queries unindexed)
├─ Constraints: Missing (no NOT NULL, CHECK, etc.)
└─ Documentation: None (no comments in schema)

ML Models (Python)
├─ LSTM: Sophisticated (Bi-LSTM, 3 layers)
├─ Feature Engineering: Good (5 features, proper scaling)
├─ Cross-Validation: Present (5-fold time series)
├─ Evaluation: Good (MAPE, R², RMSE calculated)
├─ Fallback Strategy: Present (4-tier fallback)
└─ Code Quality: Fair (has bugs: hardcoded dates)
```

---

END OF ARCHITECTURE DOCUMENT
