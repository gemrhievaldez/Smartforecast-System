#!/usr/bin/env python
"""Debug predictions endpoint output"""
import requests
import json

BASE_URL = 'http://localhost:8001/api'

# Login
login_resp = requests.post(f'{BASE_URL}/auth/login', 
                           json={'username': 'admin', 'password': 'admin123'})
token = login_resp.json().get('access_token')
headers = {'Authorization': f'Bearer {token}'}

# Get predictions
pred_resp = requests.get(f'{BASE_URL}/predictions/next-3', headers=headers)
data = pred_resp.json()

print("Full API Response:")
print(json.dumps(data, indent=2))
