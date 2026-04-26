import mysql.connector
import os
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), '.env'))

DB_HOST = "localhost"
DB_USER = "root"
DB_PASSWORD = "Zaine#2026"
DB_NAME = "smartforecast"

db = mysql.connector.connect(
    host=DB_HOST,
    user=DB_USER,
    password=DB_PASSWORD,
    database=DB_NAME
)

cursor = db.cursor()

cursor = db.cursor()
cursor.execute(f"CREATE DATABASE IF NOT EXISTS {DB_NAME}")
cursor.execute(f"USE {DB_NAME}")
cursor.execute("DROP TABLE IF EXISTS users")
cursor.execute("DROP TABLE IF EXISTS users")

# Create database if it doesn't exist
cursor.execute(f"CREATE DATABASE IF NOT EXISTS {DB_NAME}")
cursor.execute(f"USE {DB_NAME}")

# Create tables
tables = [
    """
    CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(255) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        full_name VARCHAR(255) NOT NULL,
        role VARCHAR(50) DEFAULT 'Business Owner',
        is_active TINYINT(1) DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS expenses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        date DATE NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL,
        quantity INT NOT NULL,
        total_cost DECIMAL(10,2) NOT NULL,
        uploaded_by VARCHAR(255) DEFAULT 'system',
        uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS budgets (
        id INT AUTO_INCREMENT PRIMARY KEY,
        month VARCHAR(20) NOT NULL,
        category VARCHAR(100) NOT NULL,
        budgeted_amount DECIMAL(10,2) NOT NULL,
        actual_amount DECIMAL(10,2) DEFAULT 0.0,
        created_by VARCHAR(255) DEFAULT 'system',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY unique_month_category (month, category)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS predictions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        category VARCHAR(100) NOT NULL,
        predicted_amount DECIMAL(10,2) NOT NULL,
        month VARCHAR(20) NOT NULL,
        confidence_score DECIMAL(5,2) DEFAULT 0.85,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        generated_by VARCHAR(255) DEFAULT 'system'
    )
    """,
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
        sample_size INT DEFAULT 0,
        generated_by VARCHAR(255) DEFAULT 'system',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
    """
]

for table_sql in tables:
    cursor.execute(table_sql)

db.commit()
cursor.close()
db.close()

print("Database and tables created successfully!")
