#!/usr/bin/env python3
"""
SmartForecast System Test and Launch
Verifies all services are running and launches the browser
"""

import requests
import webbrowser
import time
import subprocess
import sys

def test_backend():
    """Test if backend is running"""
    try:
        response = requests.get('http://localhost:8001/api/health', timeout=5)
        if response.status_code == 200:
            print("Backend API is running")
            return True
        else:
            print(f"Backend returned status {response.status_code}")
            return False
    except Exception as e:
        print(f"Backend not accessible: {e}")
        return False

def test_frontend():
    """Test if frontend is running"""
    try:
        response = requests.get('http://localhost:8000/html/Login.html', timeout=5)
        if response.status_code == 200:
            print("Frontend server is running")
            return True
        else:
            print(f"Frontend returned status {response.status_code}")
            return False
    except Exception as e:
        print(f"Frontend not accessible: {e}")
        return False

def test_login():
    """Test login functionality"""
    try:
        response = requests.post('http://localhost:8001/api/auth/login', 
                               json={'username': 'owner', 'password': 'owner123'},
                               timeout=5)
        if response.status_code == 200:
            data = response.json()
            if 'token' in data:
                print("Login functionality is working")
                return True
            else:
                print("Login response missing token")
                return False
        else:
            print(f"Login failed with status {response.status_code}")
            return False
    except Exception as e:
        print(f"Login test failed: {e}")
        return False

def main():
    """Main test and launch function"""
    print("SmartForecast System Test")
    print("=" * 40)
    
    # Test all services
    backend_ok = test_backend()
    frontend_ok = test_frontend()
    login_ok = test_login()
    
    print("\n" + "=" * 40)
    
    if backend_ok and frontend_ok and login_ok:
        print("ALL SYSTEMS READY!")
        print("\nLaunching browser...")
        
        # Launch browser to main login page
        webbrowser.open('http://localhost:8000/html/Login.html')
        
        print("\nLogin Credentials:")
        print("   Business Owner: owner / owner123")
        print("   Staff:          staff / staff123")
        print("   Admin:          admin / admin123")
        
        print("\nAvailable URLs:")
        print("   Main Login:     http://localhost:8000/html/Login.html")
        print("   Admin Login:    http://localhost:8000/admin/html/admin-login.html")
        print("   Dashboard:      http://localhost:8000/html/Inventory_expense_analytics.html")
        
    else:
        print("SYSTEM NOT READY")
        print("\nTroubleshooting:")
        
        if not backend_ok:
            print("   - Backend API not running on port 8001")
            print("   - Run: cd backend && python server.py")
        
        if not frontend_ok:
            print("   - Frontend server not running on port 8000")
            print("   - Run: python frontend_server.py")
        
        if not login_ok:
            print("   - Login functionality not working")
            print("   - Check database connection and user accounts")
        
        print("\nQuick Fix:")
        print("   Run: CLICK_TO_START_SMARTFORECAST.bat")
    
    print("\nPress Enter to exit...")
    input()

if __name__ == "__main__":
    main()
