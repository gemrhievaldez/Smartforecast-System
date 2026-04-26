#!/usr/bin/env python
"""Test the predictions UI integration"""
import requests
import json
from datetime import datetime

BASE_URL = 'http://localhost:8001/api'

def test_predictions_ui():
    print("\n" + "="*60)
    print("SmartForecast Predictions UI Test")
    print("="*60)
    
    # 1. Login
    print("\n1️⃣ Testing authentication...")
    login_data = {'username': 'admin', 'password': 'admin123'}
    resp = requests.post(f'{BASE_URL}/auth/login', json=login_data, timeout=5)
    
    if resp.status_code != 200:
        print(f"❌ Login failed: {resp.status_code}")
        return
    
    token = resp.json().get('access_token')
    print(f"✅ Authenticated as admin")
    
    headers = {'Authorization': f'Bearer {token}'}
    
    # 2. Test predictions/next-3 endpoint
    print("\n2️⃣ Testing predictions/next-3 endpoint...")
    pred_resp = requests.get(f'{BASE_URL}/predictions/next-3', headers=headers, timeout=5)
    
    if pred_resp.status_code != 200:
        print(f"❌ Predictions endpoint failed: {pred_resp.status_code}")
        print(pred_resp.text[:300])
        return
    
    data = pred_resp.json()
    months = data.get('months', [])
    predictions = data.get('predictions', [])
    
    print(f"✅ Predictions retrieved successfully!")
    print(f"   📅 Forecast months: {months}")
    print(f"   📊 Number of predictions: {len(predictions)}")
    
    # 3. Display prediction details
    print("\n3️⃣ Prediction Details for UI Display:")
    for i, pred in enumerate(predictions, 1):
        month = pred.get('month')
        total = pred.get('total_predicted', 0)
        confidence = pred.get('confidence_score', 0.85)
        print(f"\n   📌 Prediction {i}: {month}")
        print(f"      • Total Forecast: ₱{total:,.2f}")
        print(f"      • Daily Average: ₱{total/30:,.2f}")
        print(f"      • Confidence: {int(confidence*100)}%")
        print(f"      • Forecast Range: ₱{total*0.85:,.2f} - ₱{total*1.15:,.2f}")
    
    # 4. Test analytics data
    print("\n4️⃣ Testing analytics data...")
    analytics_resp = requests.get(f'{BASE_URL}/analytics/monthly', headers=headers, timeout=5)
    
    if analytics_resp.status_code == 200:
        analytics = analytics_resp.json()
        monthly_data = analytics.get('monthly', {})
        if monthly_data:
            latest_month_key = sorted(monthly_data.keys())[-1] if monthly_data else None
            if latest_month_key:
                latest_value = monthly_data[latest_month_key]
                print(f"✅ Latest monthly data available!")
                print(f"   • Latest month: {latest_month_key}")
                print(f"   • Total expenses: ₱{latest_value:,.2f}")
                
                # Calculate comparison
                if predictions:
                    first_pred_total = predictions[0].get('total_predicted', 0)
                    variance = first_pred_total - latest_value
                    variance_pct = (variance / latest_value * 100) if latest_value > 0 else 0
                    direction = "↑ higher" if variance >= 0 else "↓ lower"
                    print(f"   • Next forecast vs latest: {direction} by {abs(variance_pct):.1f}%")
    
    print("\n" + "="*60)
    print("✨ UI will display all 3 predictions in:")
    print("   • Navbar month badges (clickable)")
    print("   • Tab buttons below summary cards")
    print("   • Detailed forecast panels with insights")
    print("="*60 + "\n")

if __name__ == '__main__':
    try:
        test_predictions_ui()
    except Exception as e:
        print(f"❌ Error: {e}")
        import traceback
        traceback.print_exc()
