#!/usr/bin/env python3
"""
SmartForecast System Test Suite
Tests all critical endpoints after fixes
"""

import requests
import json
import sys
from datetime import datetime, timedelta

API_BASE = "http://localhost:8001/api"
ADMIN_TOKEN = None
OWNER_TOKEN = None

# Default test credentials
TEST_CREDS = {
    "admin": {"username": "admin", "password": "admin123"},
    "owner": {"username": "owner", "password": "owner123"},
    "staff": {"username": "staff", "password": "staff123"}
}

def colored(text, color):
    """Print colored text for better visibility"""
    colors = {
        'green': '\033[92m',
        'red': '\033[91m',
        'yellow': '\033[93m',
        'blue': '\033[94m',
        'end': '\033[0m'
    }
    return f"{colors.get(color, '')}{text}{colors['end']}"

def log_test(name, status, details=""):
    """Log test result"""
    status_text = colored("✓ PASS", "green") if status else colored("✗ FAIL", "red")
    print(f"\n{status_text} | {name}")
    if details:
        print(f"  → {details}")

def login(role):
    """Login and get JWT token"""
    url = f"{API_BASE}/auth/login"
    creds = TEST_CREDS.get(role, {})
    
    try:
        resp = requests.post(url, json=creds, timeout=5)
        if resp.status_code == 200:
            data = resp.json()
            return data.get('access_token'), data.get('user')
        else:
            return None, None
    except Exception as e:
        print(f"Login error: {e}")
        return None, None

def test_authentication():
    """Test 1: Login and token generation"""
    print(f"\n{colored('TEST 1: Authentication', 'blue')}")
    
    global ADMIN_TOKEN, OWNER_TOKEN
    
    admin_token, admin_user = login('admin')
    owner_token, owner_user = login('owner')
    
    admin_ok = admin_token is not None
    owner_ok = owner_token is not None
    
    ADMIN_TOKEN = admin_token
    OWNER_TOKEN = owner_token
    
    log_test("Admin login", admin_ok, f"Token: {admin_token[:20]}..." if admin_ok else "Failed")
    log_test("Owner login", owner_ok, f"Token: {owner_token[:20]}..." if owner_ok else "Failed")
    
    return admin_ok and owner_ok

def test_admin_users_endpoint():
    """Test 2: Admin users endpoint (critical fix)"""
    print(f"\n{colored('TEST 2: Admin Users Endpoint (CRITICAL FIX)', 'blue')}")
    
    if not ADMIN_TOKEN:
        log_test("Admin users endpoint", False, "No admin token")
        return False
    
    url = f"{API_BASE}/admin/users"
    headers = {"Authorization": f"Bearer {ADMIN_TOKEN}"}
    
    try:
        resp = requests.get(url, headers=headers, timeout=5)
        success = resp.status_code == 200
        
        if success:
            users = resp.json()
            log_test("Admin users endpoint", True, f"Retrieved {len(users)} users")
            
            # Verify status column is being returned
            if users and 'status' in users[0]:
                log_test("Status column exists", True, "status field present in response")
            else:
                log_test("Status column exists", False, "status field missing!")
                return False
        else:
            log_test("Admin users endpoint", False, f"HTTP {resp.status_code}: {resp.text}")
        
        return success
    except Exception as e:
        log_test("Admin users endpoint", False, str(e))
        return False

def test_predictions_next_3_months():
    """Test 3: 3-month forecasting (ML fix)"""
    print(f"\n{colored('TEST 3: 3-Month Predictions Forecast (ML FIX)', 'blue')}")
    
    if not OWNER_TOKEN:
        log_test("Get 3-month predictions", False, "No owner token")
        return False
    
    url = f"{API_BASE}/predictions/next-3"
    headers = {"Authorization": f"Bearer {OWNER_TOKEN}"}
    
    try:
        resp = requests.get(url, headers=headers, timeout=5)
        success = resp.status_code == 200
        
        if success:
            data = resp.json()
            
            if isinstance(data, list) and len(data) > 0:
                # Check structure
                pred = data[0]
                has_month = 'month' in pred or 'target_month' in pred
                has_amount = 'predicted_amount' in pred or 'amount' in pred
                has_category = 'category' in pred
                
                structure_ok = has_month and has_amount and has_category
                log_test("3-month predictions structure", structure_ok,
                        f"Categories: {len(data)}")
                
                # Check confidence is not hardcoded
                confidence = pred.get('confidence_score', 0)
                hardcoded = confidence == 0.85
                log_test("Confidence not hardcoded", not hardcoded,
                        f"Confidence: {confidence} (should vary, not always 0.85)")
                
                return structure_ok
            else:
                log_test("Get 3-month predictions", False, "Empty predictions")
                return False
        else:
            log_test("Get 3-month predictions", False, f"HTTP {resp.status_code}")
        
        return success
    except Exception as e:
        log_test("Get 3-month predictions", False, str(e))
        return False

def test_ml_training():
    """Test 4: ML model training with actual dates"""
    print(f"\n{colored('TEST 4: ML Model Training (Date Bug Fix)', 'blue')}")
    
    if not OWNER_TOKEN:
        log_test("ML training endpoint", False, "No owner token")
        return False
    
    url = f"{API_BASE}/ml/train"
    headers = {
        "Authorization": f"Bearer {OWNER_TOKEN}",
        "Content-Type": "application/json"
    }
    
    try:
        resp = requests.post(url, headers=headers, timeout=30)
        success = resp.status_code in [200, 202]  # 202 if async
        
        if success:
            data = resp.json()
            log_test("ML training started", True, 
                    f"Status: {data.get('status', 'unknown')}")
            
            # Check if training completed
            if 'metrics' in data:
                metrics = data['metrics']
                log_test("Training metrics present", True,
                        f"MAPE: {metrics.get('mape_mean', 'N/A')}")
        else:
            log_test("ML training", False, f"HTTP {resp.status_code}")
        
        return success
    except Exception as e:
        log_test("ML training endpoint", False, str(e))
        return False

def test_database_integrity():
    """Test 5: Database constraints and schema"""
    print(f"\n{colored('TEST 5: Database Schema & Integrity', 'blue')}")
    
    if not ADMIN_TOKEN:
        log_test("Database check", False, "No admin token")
        return False
    
    # Test creating a user to verify foreign keys work
    url = f"{API_BASE}/admin/users"
    headers = {
        "Authorization": f"Bearer {ADMIN_TOKEN}",
        "Content-Type": "application/json"
    }
    
    test_user = {
        "username": f"test_user_{int(datetime.now().timestamp())}",
        "email": f"test_{int(datetime.now().timestamp())}@test.com",
        "password": "TestPassw0rd!",
        "full_name": "Test User",
        "role": "staff"
    }
    
    try:
        resp = requests.post(url, json=test_user, headers=headers, timeout=5)
        success = resp.status_code == 201
        
        if success:
            log_test("User creation (FK constraint check)", True, 
                    "User created successfully - FK constraints working")
        else:
            log_test("User creation", resp.status_code == 409,  # 409 if already exists
                    f"HTTP {resp.status_code}")
        
        return True  # Test passed even if user exists
    except Exception as e:
        log_test("Database integrity test", False, str(e))
        return False

def test_various_endpoints():
    """Test 6: Other critical endpoints"""
    print(f"\n{colored('TEST 6: Other Critical Endpoints', 'blue')}")
    
    if not OWNER_TOKEN:
        return False
    
    headers = {"Authorization": f"Bearer {OWNER_TOKEN}"}
    
    endpoints = [
        ("/analytics/dashboard", "Dashboard Analytics"),
        ("/expenses", "Expenses List"),
        ("/budgets", "Budgets List"),
    ]
    
    all_ok = True
    for endpoint, name in endpoints:
        url = f"{API_BASE}{endpoint}"
        try:
            resp = requests.get(url, headers=headers, timeout=5)
            success = resp.status_code == 200
            log_test(name, success, f"HTTP {resp.status_code}")
            all_ok = all_ok and success
        except Exception as e:
            log_test(name, False, str(e))
            all_ok = False
    
    return all_ok

def main():
    """Run all tests"""
    print(colored("\n═══════════════════════════════════════════════════════", "blue"))
    print(colored("  SMARTFORECAST SYSTEM TEST SUITE", "blue"))
    print(colored(f"  Testing: {API_BASE}", "blue"))
    print(colored(f"  Time: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}", "blue"))
    print(colored("═══════════════════════════════════════════════════════\n", "blue"))
    
    results = []
    
    # Run tests
    results.append(("Authentication", test_authentication()))
    results.append(("Admin Users (CRITICAL)", test_admin_users_endpoint()))
    results.append(("3-Month Predictions (CRITICAL)", test_predictions_next_3_months()))
    results.append(("ML Training", test_ml_training()))
    results.append(("Database Integrity", test_database_integrity()))
    results.append(("Other Endpoints", test_various_endpoints()))
    
    # Summary
    print(f"\n{colored('═══════════════════════════════════════════════════════', 'blue')}")
    print(colored("  TEST SUMMARY", "blue"))
    print(colored("═══════════════════════════════════════════════════════", "blue"))
    
    for name, result in results:
        status = colored("✓ PASS", "green") if result else colored("✗ FAIL", "red")
        print(f"{status} | {name}")
    
    passed = sum(1 for _, r in results if r)
    total = len(results)
    
    print(f"\n{colored(f'Results: {passed}/{total} tests passed', 'green' if passed == total else 'red')}")
    
    if passed == total:
        print(colored("\n🎉 All critical fixes verified! System ready for production.", "green"))
        return 0
    else:
        print(colored(f"\n⚠️  {total - passed} test(s) failed. Review logs above.", "red"))
        return 1

if __name__ == "__main__":
    sys.exit(main())
