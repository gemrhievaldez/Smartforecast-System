# Improved Forecasting System for SmartForecast

This document explains the improved forecasting system that replaces the simple Moving Average + Drift model with advanced time series forecasting techniques.

## Overview

The improved system provides:
- **Better Data Preprocessing**: Proper aggregation, gap handling, and feature engineering
- **Advanced Models**: Exponential Smoothing (Holt-Winters) and Facebook Prophet
- **Feature Engineering**: Includes category and day-of-week features
- **Robust Evaluation**: Correctly calculated MAE, RMSE, and MAPE metrics

## Key Improvements

### 1. Data Preprocessing
- **Aggregation Options**: Daily (`'D'`), Weekly (`'W'`), or Monthly (`'M'`) resampling
- **Gap Handling**: Interpolate missing dates, forward-fill, or use zeros
- **Time Features**: Day of week, month, quarter, weekend indicators
- **Rolling Statistics**: 7-period rolling means and standard deviations
- **Lag Features**: Multiple lag periods (1, 7, 14, 30 days)
- **Seasonal Encoding**: Sine/cosine transformations for cyclical features

### 2. Advanced Models

#### Exponential Smoothing (Holt-Winters)
- Automatically selects trend and seasonal components
- Handles additive and multiplicative seasonality
- Robust parameter optimization
- Fallback handling for edge cases

#### Facebook Prophet
- Handles multiple seasonalities (daily, weekly, yearly)
- Automatic changepoint detection
- Holiday and event handling capabilities
- Uncertainty intervals

### 3. Feature Engineering
- **Category Encoding**: Label encoding for categorical variables
- **Temporal Features**: Cyclical encoding of time variables
- **Rolling Statistics**: Moving averages and standard deviations
- **Lag Features**: Historical value dependencies

### 4. Evaluation Metrics
- **MAE (Mean Absolute Error)**: Average absolute prediction error
- **RMSE (Root Mean Square Error)**: Square root of mean squared error
- **MAPE (Mean Absolute Percentage Error)**: Percentage error relative to actual values
- **Protected Calculations**: Handles division by zero and NaN values

## Usage

### Basic Usage

```python
from improved_forecasting import improved_forecast_pipeline
import pandas as pd

# Load your expense data
expense_df = pd.DataFrame({
    'DATE': [...],  # datetime column
    'PRODUCT NAME': [...],  # string column
    'CATEGORY': [...],  # string column
    'QUANTITY': [...],  # numeric column
    'TOTAL COST': [...]  # numeric column
})

# Run forecasting
results = improved_forecast_pipeline(
    expense_df,
    categories=['Food', 'Transport'],  # Categories to forecast
    freq='W',  # Weekly aggregation
    horizon=4,  # 4 weeks ahead
    model_type='exponential_smoothing'  # or 'prophet'
)

# Access results
for category, forecast_data in results.items():
    print(f"{category}: ${forecast_data['forecast'].sum():.2f}")
    print(f"MAE: {forecast_data['metrics']['mae']:.4f}")
    print(f"MAPE: {forecast_data['metrics']['mape']:.2f}%")
```

### Integration with Existing System

```python
from integration_script import run_improved_forecasting

# Run forecasting for all categories
results = run_improved_forecasting(
    target_month='2024-02',  # Optional target month
    freq='W',  # Data frequency
    horizon=4,  # Forecast periods
    model_type='exponential_smoothing'
)

# Generate report
from integration_script import generate_forecast_report
report = generate_forecast_report(results)
print(report)
```

### Model Comparison

```python
from integration_script import compare_models

# Compare Exponential Smoothing vs Prophet
comparison = compare_models(
    expense_df,
    categories=['Food', 'Transport'],
    freq='W',
    horizon=4
)

# Analyze results
for model_name, model_results in comparison.items():
    print(f"\n{model_name.upper()}:")
    for category, data in model_results.items():
        print(f"  {category}: MAE={data['metrics']['mae']:.4f}")
```

## Configuration Options

### Data Frequency (`freq`)
- `'D'`: Daily aggregation
- `'W'`: Weekly aggregation (recommended for 6 months of data)
- `'M'`: Monthly aggregation

### Model Types (`model_type`)
- `'exponential_smoothing'`: Holt-Winters Exponential Smoothing (default)
- `'prophet'`: Facebook Prophet

### Forecast Horizon
- Number of periods to forecast ahead
- For weekly data with 4-week horizon = 1 month ahead

## Troubleshooting

### Common Issues

1. **MAE = 0.00 and High MAPE/RMSE**
   - This indicates the fallback model is being used
   - Check if statsmodels is properly installed
   - Ensure sufficient data points (minimum 3)

2. **Model Fitting Failures**
   - Try different model types
   - Reduce seasonal periods for short time series
   - Check data quality and outliers

3. **Memory Issues with Large Datasets**
   - Use weekly or monthly aggregation
   - Limit forecast horizon
   - Process categories individually

### Data Requirements

- **Minimum Data Points**: 3 per category
- **Recommended**: 6+ months for reliable forecasting
- **Data Quality**: Clean dates and numeric values required

## Performance Tips

1. **For Short Time Series (< 6 months)**:
   - Use weekly aggregation
   - Set seasonal_periods=None
   - Use Exponential Smoothing over Prophet

2. **For Long Time Series (> 1 year)**:
   - Use daily aggregation
   - Enable seasonality
   - Consider Prophet for complex patterns

3. **For Multiple Categories**:
   - Process categories in parallel if possible
   - Use batch processing for large datasets

## Dependencies

Required packages:
```
pandas>=1.0.0
numpy>=1.18.0
scikit-learn>=0.22.0
statsmodels>=0.12.0
prophet>=1.0.0
mysql-connector-python>=8.0.0
python-dotenv>=0.19.0
```

Install with:
```bash
pip install pandas numpy scikit-learn statsmodels prophet mysql-connector-python python-dotenv
```

## Integration with SmartForecast

To integrate with the existing SmartForecast system:

1. Replace the `forecast_time_series` function in `server.py`
2. Update the `predict_next_month` function to use the new pipeline
3. Modify the database queries to match the new data format
4. Update the API endpoints to return the enhanced metrics

The integration script (`integration_script.py`) provides examples of how to connect the improved forecasting with the existing database and API structure.