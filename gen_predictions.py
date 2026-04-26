#!/usr/bin/env python
"""Generate and test predictions for UI"""
import requests

BASE_URL = 'http://localhost:8001/api'

# Login
login_resp = requests.post(f'{BASE_URL}/auth/login', 
                           json={'username': 'admin', 'password': 'admin123'})
token = login_resp.json().get('access_token')
headers = {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'}

# Generate predictions
print("📊 Generating predictions...")
gen_resp = requests.post(f'{BASE_URL}/predictions/generate', 
                        json={}, 
                        headers=headers)
print(f"   Status: {gen_resp.status_code}")
if gen_resp.status_code in [200, 201]:
    print(f"   ✅ Predictions generated")
    result = gen_resp.json()
    print(f"   Message: {result.get('message', result)}")
else:
    print(f"   Status: {gen_resp.status_code}")
    print(f"   Error: {gen_resp.text[:300]}")

# Now retrieve predictions
print("\n📥 Retrieving predictions for next 3 months...")
pred_resp = requests.get(f'{BASE_URL}/predictions/next-3', headers=headers)
data = pred_resp.json()

print(f"   Months: {data.get('months')}")
predictions = data.get('predictions', [])
print(f"   Total predictions: {len(predictions)}")

if predictions:
    for pred in predictions:
        print(f"\n   📌 {pred.get('month')}")
        print(f"      Amount: ₱{pred.get('total_predicted', 0):,.2f}")
        print(f"      Confidence: {int(pred.get('confidence_score', 0.85)*100)}%")
    print("\n✨ All 3 months will now display in the UI!")
else:
    print("\n⚠️  No predictions generated yet. Check if there's enough expense data.")
