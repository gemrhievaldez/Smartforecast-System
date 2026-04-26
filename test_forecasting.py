"""Test the improved forecasting system"""
from backend.improved_forecasting import forecast_time_series_improved, calculate_metrics
import numpy as np

print("=" * 60)
print("TESTING IMPROVED FORECASTING SYSTEM")
print("=" * 60)
print()

# Test data - simulate 6 months of weekly expense data
values = np.array([100, 110, 95, 115, 120, 125, 130, 135, 140, 145, 150, 155, 
                   160, 165, 170, 175, 180, 185, 190, 195, 200, 205, 210, 215, 220, 225])

print('Testing forecast_time_series_improved function...')
print(f'Input values (26 weeks of data): {len(values)} data points')
print(f'Values: {values}')
print()

# Test with seasonal periods
print("Generating forecast for next 4 weeks...")
forecast, model_name = forecast_time_series_improved(values, horizon=4, seasonal_periods=4)
print(f'Model used: {model_name}')
print(f'Forecast for next 4 weeks: {forecast}')
print()

# Calculate metrics on test set
print("Testing model accuracy with train/test split...")
train_values = values[:20]
test_values = values[20:]
print(f'Train values (20 weeks): {len(train_values)} points')
print(f'Actual test values (6 weeks): {test_values}')
print()

train_forecast, model_name_test = forecast_time_series_improved(train_values, horizon=len(test_values), seasonal_periods=4)
print(f'Model predictions on test set: {train_forecast}')
print(f'Model used: {model_name_test}')
print()

metrics = calculate_metrics(test_values, train_forecast)
print('METRICS RESULTS:')
print(f'  MAE (Mean Absolute Error): {metrics["mae"]:.4f}')
print(f'  RMSE (Root Mean Squared Error): {metrics["rmse"]:.4f}')
print(f'  MAPE (Mean Absolute Percentage Error): {metrics["mape"]:.4f}%')
print(f'  R² Score: {metrics["r2"]:.4f}')
print()

print("=" * 60)
print("TEST COMPLETE")
print("=" * 60)
