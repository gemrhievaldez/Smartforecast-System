"""Comprehensive Login System Test"""
import mysql.connector
from werkzeug.security import check_password_hash, generate_password_hash

# Database config
DB_HOST = "localhost"
DB_USER = "root"
DB_PASSWORD = "Zaine#2026"
DB_NAME = "smartforecast"

print("=" * 70)
print("HARDENED LOGIN SYSTEM - COMPREHENSIVE TEST")
print("=" * 70)
print()

try:
    # Connect to database
    print("1. Connecting to database...")
    db = mysql.connector.connect(
        host=DB_HOST,
        user=DB_USER,
        password=DB_PASSWORD,
        database=DB_NAME,
        connection_timeout=10
    )
    print("   ✓ Database connection successful\n")
    
    # Check table structure
    print("2. Verifying table structure...")
    cursor = db.cursor(dictionary=True)
    cursor.execute("DESCRIBE users")
    columns = {row['Field']: row for row in cursor.fetchall()}
    
    required = ['id', 'username', 'email', 'password_hash', 'role', 'full_name', 'is_active']
    for col in required:
        if col in columns:
            print(f"   ✓ Column '{col}' exists ({columns[col]['Type']})")
        else:
            print(f"   ✗ Column '{col}' MISSING")
    print()
    
    # Check default users
    print("3. Checking default users...")
    cursor.execute("SELECT username, email, role, is_active FROM users ORDER BY id")
    users = cursor.fetchall()
    
    if not users:
        print("   ✗ NO USERS FOUND IN DATABASE")
    else:
        print(f"   ✓ Found {len(users)} users in database:\n")
        for user in users:
            status = "✓ ACTIVE" if user['is_active'] else "✗ INACTIVE"
            print(f"      - {user['username']:15} | {user['email']:35} | {user['role']:15} | {status}")
    print()
    
    # Test password hashing
    print("4. Testing password hash verification...")
    cursor.execute("SELECT username, password_hash FROM users LIMIT 1")
    test_user = cursor.fetchone()
    
    if test_user:
        username = test_user['username']
        password_hash = test_user['password_hash']
        
        print(f"   Testing user: {username}")
        print(f"   Hash format: {password_hash[:20]}...{password_hash[-10:]}")
        
        # Test correct passwords
        test_cases = [
            ("staffpass", False),  # wrong password
        ]
        
        if username == 'admin':
            test_cases = [("admin123", True), ("wrongpass", False)]
        elif username == 'owner':
            test_cases = [("owner123", True), ("wrongpass", False)]
        elif username == 'staff':
            test_cases = [("staff123", True), ("wrongpass", False)]
        
        for test_pwd, should_pass in test_cases:
            try:
                result = check_password_hash(password_hash, test_pwd)
                status = "✓ PASS" if result else "✗ FAIL"
                expected = "CORRECT" if should_pass else "REJECTED"
                match = "✓" if result == should_pass else "✗"
                print(f"   {match} Password '{test_pwd}': {status} ({expected})")
            except Exception as e:
                print(f"   ✗ Error testing password: {e}")
    print()
    
    # Test login scenarios
    print("5. Simulating login scenarios...")
    test_logins = [
        ("owner", "owner123", True),      # correct
        ("owner", "wrongpass", False),    # wrong password
        ("nonexistent", "pass123", False), # user doesn't exist
        ("", "pass", False),               # no username
        ("owner", "", False),              # no password
    ]
    
    for user, pwd, should_succeed in test_logins:
        cursor.execute(
            "SELECT id, username, email, password_hash, role, is_active FROM users WHERE username = %s OR email = %s LIMIT 1",
            (user, user)
        )
        db_user = cursor.fetchone()
        
        if not db_user:
            result = False
            reason = "user_not_found"
        elif not db_user['is_active']:
            result = False
            reason = "account_inactive"
        else:
            try:
                result = check_password_hash(db_user['password_hash'], pwd)
                reason = "password_ok" if result else "password_wrong"
            except Exception as e:
                result = False
                reason = f"hash_error: {str(e)[:30]}"
        
        status = "✓ SUCCESS" if result == should_succeed else "✗ FAILED"
        print(f"   {status} | user='{user}' pwd='{pwd}' | {reason}")
    print()
    
    cursor.close()
    db.close()
    
    print("=" * 70)
    print("✓ ALL TESTS COMPLETED")
    print("=" * 70)
    print()
    print("LOGIN CREDENTIALS:")
    print("  - Admin:  username='admin' password='admin123'")
    print("  - Owner:  username='owner' password='owner123'")
    print("  - Staff:  username='staff' password='staff123'")
    print()
    
except Exception as e:
    print(f"✗ TEST FAILED: {e}")
    import traceback
    traceback.print_exc()
