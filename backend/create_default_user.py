import mysql.connector
from werkzeug.security import generate_password_hash
from datetime import datetime
import os
from dotenv import load_dotenv

load_dotenv()

DB_HOST = "localhost"
DB_USER = "root"
DB_PASSWORD = "Zaine#2026"
DB_NAME = "smartforecast"

def create_default_user():
    try:
        print(f"Connecting to database {DB_NAME} at {DB_HOST}...")
        db = mysql.connector.connect(
            host=DB_HOST,
            user=DB_USER,
            password=DB_PASSWORD,
            database=DB_NAME,
            connection_timeout=10
        )

        cursor = db.cursor()

        # Check if default users already exist
        cursor.execute("SELECT username FROM users WHERE username IN ('admin', 'owner', 'staff')")
        existing_usernames = [row[0] for row in cursor.fetchall()]

        # Create default admin user if not exists
        if 'admin' not in existing_usernames:
            hashed_password_admin = generate_password_hash("admin123")
            cursor.execute(
                "INSERT INTO users (username, email, password_hash, full_name, role, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
                ("admin", "admin@smartforecast.com", hashed_password_admin, "Admin User", "admin", datetime.now())
            )

        # Create default business owner user if not exists
        if 'owner' not in existing_usernames:
            hashed_password_owner = generate_password_hash("owner123")
            cursor.execute(
                "INSERT INTO users (username, email, password_hash, full_name, role, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
                ("owner", "businessowner@smartforecast.com", hashed_password_owner, "Business Owner", "businessowner", datetime.now())
            )

        # Create default staff user if not exists
        if 'staff' not in existing_usernames:
            hashed_password_staff = generate_password_hash("staff123")
            cursor.execute(
                "INSERT INTO users (username, email, password_hash, full_name, role, created_at) VALUES (%s, %s, %s, %s, %s, %s)",
                ("staff", "staff@smartforecast.com", hashed_password_staff, "Staff User", "staff", datetime.now())
            )

        db.commit()
        cursor.close()
        db.close()

        print("Default users created successfully!")
        print("Admin - Username: admin Password: admin123")
        print("Business Owner - Username: businessowner Password: owner123")
        print("Staff - Username: staff Password: staff123")

    except Exception as e:
        print(f"Error creating default user: {str(e)}")

if __name__ == "__main__":
    create_default_user()
