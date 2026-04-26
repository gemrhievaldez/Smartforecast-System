"""Test the backend server's forecasting integration"""
import sys
sys.path.insert(0, 'backend')

# Test if improved forecasting is available
try:
    from improved_forecasting import forecast_time_series_improved, calculate_metrics
    print("✓ Improved forecasting module imported successfully")
except ImportError as e:
    print(f"✗ Failed to import improved forecasting: {e}")
    sys.exit(1)

# Test if Prophet is available
try:
    from prophet import Prophet
    print("✓ Prophet library is available")
except ImportError:
    print("✗ Prophet library is NOT available")

# Test if statsmodels is available
try:
    from statsmodels.tsa.holtwinters import ExponentialSmoothing
    print("✓ Statsmodels (Exponential Smoothing) is available")
except ImportError:
    print("✗ Statsmodels is NOT available")

# Test if scikit-learn is available
try:
    from sklearn.linear_model import LinearRegression
    print("✓ Scikit-learn (Linear Regression) is available")
except ImportError:
    print("✗ Scikit-learn is NOT available")

print("\n" + "="*60)
print("BACKEND INTEGRATION TEST")
print("="*60 + "\n")

# Now test if server.py can import
try:
    import server
    print("✓ Backend server.py imported successfully")
    print(f"✓ Improved Forecasting Available: {server.IMPROVED_FORECASTING_AVAILABLE}")
    print("\n✓ System is ready for testing!")
except Exception as e:
    print(f"✗ Failed to import server.py: {e}")
    import traceback
    traceback.print_exc()
    sys.exit(1)
