#!/usr/bin/env python
import requests, json
BASE_URL='http://localhost:8001/api'

# login
auth = requests.post(f'{BASE_URL}/auth/login', json={'username':'admin','password':'admin123'})
if not auth.ok:
    print('login failed', auth.text)
    raise SystemExit(1)
token = auth.json().get('access_token')
headers={'Authorization':f'Bearer {token}'}

resp = requests.get(f'{BASE_URL}/analytics/trends', headers=headers)
print('STATUS', resp.status_code)
try:
    print(json.dumps(resp.json(), indent=2))
except Exception:
    print(resp.text)
