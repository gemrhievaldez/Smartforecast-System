#!/usr/bin/env python
"""Flask-based frontend server for SmartForecast"""
from flask import Flask, send_from_directory, redirect
import os

app = Flask(__name__, static_folder='Frontend/src')

# Serve user files
@app.route('/')
def index():
    return redirect('/html/Login.html')

@app.route('/html/<path:filename>')
def serve_html(filename):
    return send_from_directory('Frontend/src/user/html', filename)

@app.route('/css/<path:filename>')
def serve_css(filename):
    return send_from_directory('Frontend/src/user/css', filename)

@app.route('/js/<path:filename>')
def serve_js(filename):
    return send_from_directory('Frontend/src/user/js', filename)

@app.route('/assets/<path:filename>')
def serve_assets(filename):
    return send_from_directory('Frontend/src/user/assets', filename)

# Admin routes
@app.route('/admin/html/<path:filename>')
def serve_admin_html(filename):
    return send_from_directory('Frontend/src/admin/html', filename)

@app.route('/admin/css/<path:filename>')
def serve_admin_css(filename):
    return send_from_directory('Frontend/src/admin/css', filename)

@app.route('/admin/js/<path:filename>')
def serve_admin_js(filename):
    return send_from_directory('Frontend/src/admin/js', filename)

@app.route('/admin/assets/<path:filename>')
def serve_admin_assets(filename):
    return send_from_directory('Frontend/src/admin/assets', filename)

if __name__ == '__main__':
    print("\nSmartForecast Frontend Server")
    print("=" * 40)
    print("Main Login:     http://localhost:8000/html/Login.html")
    print("Register:       http://localhost:8000/html/Register.html")
    print("Admin Login:    http://localhost:8000/admin/html/admin-login.html")
    print("Business Owner: http://localhost:8000/html/business-owner-login.html")
    print("Staff Login:    http://localhost:8000/html/staff-login.html")
    print("=" * 40 + "\n")
    app.run(port=8000, debug=True)
