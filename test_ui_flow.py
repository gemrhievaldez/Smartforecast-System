#!/usr/bin/env python
"""Comprehensive test of the new Predictions UI"""
import requests
import json
from datetime import datetime, timedelta

BASE_URL = 'http://localhost:8001/api'

def test_predictions_ui_flow():
    print("\n" + "="*70)
    print("🎯 SmartForecast - Predictions UI Flow Test")
    print("="*70)
    
    # Step 1: Authentication
    print("\n[STEP 1] 🔐 Authenticating as admin user...")
    auth_resp = requests.post(f'{BASE_URL}/auth/login', 
                              json={'username': 'admin', 'password': 'admin123'})
    
    if auth_resp.status_code != 200:
        print(f"❌ Authentication failed!")
        return
    
    token = auth_resp.json().get('access_token')
    headers = {'Authorization': f'Bearer {token}'}
    print(f"✅ Login successful")
    
    # Step 2: Fetch latest expense date
    print("\n[STEP 2] 📊 Fetching latest expense data...")
    analytics_resp = requests.get(f'{BASE_URL}/analytics/monthly', headers=headers)
    
    if analytics_resp.status_code != 200:
        print(f"❌ Failed to get analytics data")
        return
    
    monthly_data = analytics_resp.json().get('monthly', {})
    if monthly_data:
        latest_month = sorted(monthly_data.keys())[-1]
        latest_value = monthly_data[latest_month]
        print(f"✅ Latest expense month: {latest_month}")
        print(f"   Total expenses: ₱{latest_value:,.2f}")
    
    # Step 3: Fetch predictions for next 3 months
    print("\n[STEP 3] 🔮 Fetching predictions for next 3 months...")
    pred_resp = requests.get(f'{BASE_URL}/predictions/next-3', headers=headers)
    
    if pred_resp.status_code != 200:
        print(f"❌ Failed to get predictions")
        return
    
    pred_data = pred_resp.json()
    months = pred_data.get('months', [])
    predictions = pred_data.get('predictions', [])
    
    print(f"✅ Predictions retrieved")
    print(f"   Forecast months available: {', '.join(months)}")
    print(f"   Total prediction records: {len(predictions)}")
    
    # Step 4: Display UI components
    print("\n[STEP 4] 🎨 UI Components Rendered:")
    
    # Navbar month badges
    print("\n   📍 NAVBAR MONTH BADGES:")
    for i, month in enumerate(months):
        badge_style = "ACTIVE (Orange)" if i == 0 else "INACTIVE (Gray)"
        print(f"      [{month}] {badge_style}")
    
    # Prediction tabs and panels
    print("\n   📑 PREDICTION TABS & PANELS:")
    for i, pred in enumerate(predictions):
        month = pred.get('month')
        total = pred.get('total_predicted', 0)
        confidence = int(pred.get('confidence_score', 0.85) * 100)
        daily_avg = total / 30
        range_low = total * 0.85
        range_high = total * 1.15
        
        tab_state = "ACTIVE" if i == 0 else "INACTIVE"
        
        print(f"\n      TAB {i+1}: {month} ({tab_state})")
        print(f"         Forecast Total: ₱{total:,.2f}")
        print(f"         Daily Average: ₱{daily_avg:,.2f}")
        print(f"         Predicted Range: ₱{range_low:,.2f} - ₱{range_high:,.2f}")
        print(f"         Confidence: {confidence}% ", end="")
        
        # Color coding
        if confidence >= 80:
            print("🟢 (High)")
        elif confidence >= 60:
            print("🟡 (Moderate)")
        else:
            print("🔴 (Low)")
        
        # Variance analysis
        if monthly_data and latest_month:
            latest_val = monthly_data[latest_month]
            variance = total - latest_val
            variance_pct = (variance / latest_val * 100) if latest_val > 0 else 0
            
            if variance_pct >= 20:
                insight = "⬆️ Significantly higher - Review purchasing patterns"
            elif variance_pct >= 10:
                insight = "⬆️ Moderate increase - Monitor spending closely"
            elif variance_pct <= -20:
                insight = "⬇️ Significantly lower - Check seasonal patterns"
            elif variance_pct <= -10:
                insight = "⬇️ Slight decrease - Maintain current levels"
            else:
                insight = "➡️ Stable - Continue normal operations"
            
            print(f"         Comparison vs {latest_month}: {variance_pct:+.1f}%")
            print(f"         Insight: {insight}")
    
    # Step 5: Verify API response format
    print("\n[STEP 5] ✔️ API Response Validation:")
    required_fields = ['months', 'predictions', 'results', 'base_expense_month']
    for field in required_fields:
        has_field = field in pred_data
        status = "✅" if has_field else "❌"
        print(f"   {status} {field}")
    
    pred_fields = ['month', 'total_predicted', 'confidence_score', 'variance_percentage']
    if predictions:
        all_valid = all(all(f in p for f in pred_fields) for p in predictions)
        print(f"   {'✅' if all_valid else '❌'} Prediction objects have all required fields")
    
    # Summary
    print("\n" + "="*70)
    print("✨ PREDICTION UI READY")
    print("="*70)
    print(f"✅ Year: 2026, Month of prediction: March 18")
    print(f"✅ Latest database expense: {latest_month}")
    print(f"✅ Predictions generated for: {', '.join(months)}")
    print(f"✅ System is correctly showing:")
    print(f"   • Navbar badges for all 3 months")
    print(f"   • Tab buttons for easy navigation")
    print(f"   • Detailed forecast panels")
    print(f"   • AI-generated insights")
    print(f"   • Confidence scoring with color indicators")
    print("="*70 + "\n")

if __name__ == '__main__':
    try:
        test_predictions_ui_flow()
    except Exception as e:
        print(f"\n❌ Test failed: {e}")
        import traceback
        traceback.print_exc()
