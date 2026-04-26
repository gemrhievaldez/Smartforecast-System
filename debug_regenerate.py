#!/usr/bin/env python
import requests, json
BASE_URL='http://localhost:8001/api'

# login
auth = requests.post(f'{BASE_URL}/auth/login', json={'username':'admin','password':'admin123'})
if not auth.ok:
    print('login failed', auth.text)
    raise SystemExit(1)
token = auth.json().get('access_token')
headers={'Authorization':f'Bearer {token}', 'Content-Type':'application/json'}

months = ['2025-10','2025-11','2025-12']
for m in months:
    resp = requests.post(f'{BASE_URL}/predictions/generate', headers=headers, json={'month': m})
    print('POST', m, resp.status_code)
    try:
        print(json.dumps(resp.json(), indent=2))
    except Exception:
        print(resp.text)

# fetch next-3
resp = requests.get(f'{BASE_URL}/predictions/next-3', headers={'Authorization':f'Bearer {token}'})
print('NEXT-3', resp.status_code)
print(json.dumps(resp.json(), indent=2))
