import torch
import torch.nn as nn
import torch.optim as optim
import torch.optim.lr_scheduler as schedulers
import numpy as np
import pandas as pd
from sklearn.preprocessing import MinMaxScaler
from sklearn.metrics import r2_score, mean_squared_error, mean_absolute_error
from sklearn.model_selection import TimeSeriesSplit
import logging

logger = logging.getLogger(__name__)

class LSTMModel(nn.Module):
    """Enhanced Bi-LSTM v2 for expense forecasting with multi-features"""
    def __init__(self, input_size=5, hidden_size=128, num_layers=3, dropout=0.15):
        super(LSTMModel, self).__init__()
        self.hidden_size = hidden_size
        self.num_layers = num_layers
        
        self.lstm = nn.LSTM(input_size, hidden_size, num_layers, 
                           batch_first=True, dropout=dropout, bidirectional=True)
        self.bn = nn.BatchNorm1d(hidden_size * 2)
        self.fc = nn.Linear(hidden_size * 2, hidden_size)
        self.dropout = nn.Dropout(dropout)
        self.fc_out = nn.Linear(hidden_size, 1)
        self.relu = nn.ReLU()
        
    def forward(self, x):
        h0 = torch.zeros(self.num_layers * 2, x.size(0), self.hidden_size).to(x.device)
        c0 = torch.zeros(self.num_layers * 2, x.size(0), self.hidden_size).to(x.device)
        
        out, _ = self.lstm(x, (h0, c0))
        out = out[:, -1, :]
        out = self.bn(out)
        out = self.fc(self.relu(out))
        out = self.dropout(out)
        out = self.fc_out(self.relu(out))
        return out

def prepare_sequences(series, quantity, seq_len=21, dates=None):
    """Multi-feature sequences: log_cost, lags, quantity, day-of-week"""
    n = len(series)
    
    # If dates not provided, use current date backwards (safer than hardcoded 2025)
    if dates is None:
        dates = pd.date_range(end=pd.Timestamp.today(), periods=n, freq='D')
    else:
        dates = pd.to_datetime(dates)
    
    # Log cost
    log_cost = np.log1p(series)
    
    # Lags (forward-fill first)
    lag1 = np.roll(log_cost, 1); lag1[0] = log_cost[0]
    lag3 = np.roll(log_cost, 3); lag3[:3] = log_cost[:3]
    
    # Day-of-week features (0=Monday, 5-6=Weekend)
    # Use actual dates for correct week pattern
    day_of_week = np.array([d.dayofweek / 6.0 for d in dates])  # Normalize 0-6 to 0-1
    is_weekend = np.where(dates.weekday >= 5, 1.0, 0.0)
    
    # Features: log_cost, lag1, lag3, quantity, day_of_week, is_weekend
    features = np.column_stack([log_cost, lag1, lag3, quantity, day_of_week, is_weekend])
    
    scaler = MinMaxScaler()
    features_scaled = scaler.fit_transform(features)
    
    X, y = [], []
    for i in range(seq_len, len(features_scaled)):
        X.append(features_scaled[i-seq_len:i])
        y.append(features_scaled[i, 0])  # Predict current log_cost
    
    return np.array(X), np.array(y), scaler

def compute_mape(y_true, y_pred):
    """Safe MAPE %"""
    y_true, y_pred = np.array(y_true), np.array(y_pred)
    mask = y_true > 0
    if np.sum(mask) == 0:
        return 0.0
    return 100 * np.mean(np.abs((y_true[mask] - y_pred[mask]) / y_true[mask]))

def cross_validate_lstm(series, quantity, seq_len=21, device='cpu', n_splits=5):
    """TimeSeries CV metrics"""
    tscv = TimeSeriesSplit(n_splits=min(n_splits, len(series)//10))
    cv_scores = []
    
    for train_idx, val_idx in tscv.split(series):
        train_series, val_series = series[train_idx], series[val_idx]
        train_qty, val_qty = quantity[train_idx], quantity[val_idx]
        
        forecast, _ = train_lstm(train_series, train_qty, seq_len=min(seq_len, len(train_series)//4), epochs=30, device=device)
        
        val_len = min(len(val_series), len(forecast))
        mape = compute_mape(val_series[-val_len:], forecast[-val_len:])
        cv_scores.append(mape)
    
    return {
        'cv_mape_mean': np.mean(cv_scores),
        'cv_mape_std': np.std(cv_scores),
        'cv_mapes': cv_scores
    }

def train_lstm(series, quantity=None, epochs=30, seq_len=21, lr=0.001, device='cpu', early_stop_patience=15, dates_list=None):
    """Simplified forecasting entrypoint — no day-of-week / is_payday features and no small-window sliding training.
    This implementation focuses on producing a stable 3-month (90-day) forecast. If a robust statistical fitter
    is available (statsmodels ExponentialSmoothing) it will be used; otherwise falls back to a simple trend forecast.
    Returns (forecast_90_days, results_dict).
    """
    n = int(len(series))
    series = np.array(series, dtype=float)
    if n == 0:
        return np.zeros(90, dtype=np.float32), {'model': 'none', 'metrics': {}, 'total_size': 0}

    # Keep values non-negative
    series = np.clip(series, 0, None)

    # Prepare a simple univariate series (we deliberately remove DayOfWeek / Is_Payday features)
    try:
        from statsmodels.tsa.holtwinters import ExponentialSmoothing
        # Use additive damped trend if enough data, otherwise simple level forecasting
        use_seasonal = False
        seasonal_periods = None
        if n >= 90:
            seasonal_periods = None

        # Fit Exponential Smoothing robustly
        try:
            model = ExponentialSmoothing(series, trend='add', damped_trend=True, seasonal=None, seasonal_periods=seasonal_periods, initialization_method='estimated')
            fitted = model.fit(optimized=True)
            fcst = np.array(fitted.forecast(90), dtype=np.float32)

            # In-sample fitted values for metric computation (compare last portion)
            fitted_vals = np.array(fitted.fittedvalues, dtype=float)
            # Compute metrics using the portion of the series that has fitted values
            compare_len = min(len(fitted_vals), n)
            true_comp = series[-compare_len:]
            pred_comp = fitted_vals[-compare_len:]

            metrics = {
                'r2': float(r2_score(true_comp, pred_comp)) if compare_len > 1 else 0.0,
                'rmse': float(np.sqrt(mean_squared_error(true_comp, pred_comp))) if compare_len > 0 else 0.0,
                'mae': float(mean_absolute_error(true_comp, pred_comp)) if compare_len > 0 else 0.0,
                'mape': float(compute_mape(true_comp, pred_comp)) if compare_len > 0 else 0.0
            }

            results = {'model': 'ExpSmooth', 'metrics': metrics, 'total_size': n}
            return np.clip(fcst, 0, None).astype(np.float32), results
        except Exception:
            # Fall back to simple trend forecast below
            pass
    except Exception:
        # statsmodels not available — fall back
        pass

    # Fallback deterministic trend forecast using recent slope/mean
    fcst = trend_mean_forecast(series, 90)
    # Compute simple in-sample metrics using last min(30,n) points
    comp_len = min(30, n)
    if comp_len > 1:
        recent_true = series[-comp_len:]
        recent_pred = np.repeat(np.mean(series[-comp_len:]), comp_len)
        metrics = {
            'r2': float(r2_score(recent_true, recent_pred)) if comp_len > 1 else 0.0,
            'rmse': float(np.sqrt(mean_squared_error(recent_true, recent_pred))),
            'mae': float(mean_absolute_error(recent_true, recent_pred)),
            'mape': float(compute_mape(recent_true, recent_pred))
        }
    else:
        metrics = {'r2': 0.0, 'rmse': 0.0, 'mae': 0.0, 'mape': 0.0}

    return np.clip(fcst, 0, None).astype(np.float32), {'model': 'trend_fallback', 'metrics': metrics, 'total_size': n}

def trend_mean_forecast(series, horizon):
    """Fallback trend"""
    series = np.array(series)
    if len(series) == 0:
        return np.zeros(horizon, dtype=np.float32)
    
    recent_mean = np.mean(series[-min(7, len(series)):])
    if len(series) > 3:
        x = np.arange(len(series))
        slope = np.polyfit(x, series, 1)[0]
        trend = recent_mean + slope * np.arange(1, horizon + 1)
    else:
        trend = np.full(horizon, recent_mean)
    
    return np.clip(trend, 0, None).astype(np.float32)

