# improved_forecasting.py - Production forecasting pipeline for SmartForecast

import logging
from datetime import datetime

import numpy as np
import pandas as pd

from lstm_model import train_lstm, compute_mape, trend_mean_forecast

logger = logging.getLogger(__name__)
IMPROVED_FORECASTING_AVAILABLE = True


def _months_between(a_month: str, b_month: str) -> int:
    """Return number of months from a_month to b_month (YYYY-MM)."""
    try:
        a = pd.to_datetime(f"{a_month}-01")
        b = pd.to_datetime(f"{b_month}-01")
        return (b.year - a.year) * 12 + (b.month - a.month)
    except Exception:
        return 0


def _normalize_month_key(month_key: str) -> str:
    """Normalize inputs such as YYYY-MM or YYYY-MM-DD into YYYY-MM."""
    try:
        return pd.to_datetime(f"{str(month_key)[:7]}-01").strftime("%Y-%m")
    except Exception:
        return datetime.now().strftime("%Y-%m")


def _days_in_month(month_key: str) -> int:
    month_key = _normalize_month_key(month_key)
    try:
        start = pd.to_datetime(f"{month_key}-01")
        return int((start + pd.offsets.MonthEnd(0)).day)
    except Exception:
        return 30


def _build_monthly_series(dates, costs):
    """Aggregate daily history into a month-start indexed series."""
    if dates is None or len(dates) == 0 or len(costs) == 0:
        return pd.Series(dtype=float)

    df = pd.DataFrame({
        "date": pd.to_datetime(dates),
        "cost": np.array(costs, dtype=float),
    }).dropna(subset=["date"])

    if df.empty:
        return pd.Series(dtype=float)

    monthly = (
        df.set_index("date")
        .resample("MS")["cost"]
        .sum()
        .astype(float)
    )
    return monthly.sort_index()


def project_month_total_from_series(monthly_series, target_month: str):
    """Project a target month's total from historical monthly totals."""
    try:
        if monthly_series is None:
            return 0.0, {}

        if not isinstance(monthly_series, pd.Series):
            monthly_series = pd.Series(monthly_series, dtype=float)

        series = monthly_series.copy()
        if series.empty:
            return 0.0, {}

        try:
            series.index = pd.to_datetime(series.index)
        except Exception:
            series.index = pd.to_datetime([f"{_normalize_month_key(x)}-01" for x in series.index])

        series = series.sort_index().astype(float).fillna(0.0)
        if series.empty:
            return 0.0, {}

        target_month = _normalize_month_key(target_month)
        latest_month = series.index[-1].strftime("%Y-%m")
        months_ahead = max(_months_between(latest_month, target_month), 0)

        recent_tail = series.tail(min(4, len(series)))
        weights = np.arange(1, len(recent_tail) + 1, dtype=float)
        weighted_mean = float(np.average(recent_tail.values, weights=weights)) if len(recent_tail) else 0.0

        last_total = float(series.iloc[-1]) if len(series) else 0.0
        baseline = float((0.7 * last_total) + (0.3 * weighted_mean)) if weighted_mean > 0 else last_total

        pct_changes = recent_tail.pct_change().replace([np.inf, -np.inf], np.nan).dropna()
        if len(pct_changes):
            trend = float(np.median(pct_changes.values))
        else:
            trend = 0.0
        trend = float(np.clip(trend, -0.12, 0.15))

        projected = float(baseline * ((1.0 + trend) ** months_ahead))

        recent_window = series.tail(min(6, len(series)))
        recent_min = float(recent_window.min()) if len(recent_window) else 0.0
        recent_max = float(recent_window.max()) if len(recent_window) else last_total
        recent_median = float(recent_window.median()) if len(recent_window) else baseline

        upper_bound = max(
            last_total * (1.20 + 0.08 * months_ahead),
            baseline * 1.35,
            recent_median * 1.40,
            recent_max * 1.10,
        )
        lower_bound = max(
            0.0,
            min(
                last_total * max(0.50, 0.82 - (0.05 * months_ahead)),
                baseline * 0.62,
                recent_median * 0.60,
                recent_min * 0.80 if recent_min > 0 else last_total * 0.45,
            )
        )

        if not np.isfinite(projected) or projected < 0:
            projected = baseline or last_total

        projected = float(np.clip(projected, lower_bound, upper_bound))
        diagnostics = {
            "latest_month": latest_month,
            "last_total": last_total,
            "baseline": baseline,
            "trend": trend,
            "months_ahead": months_ahead,
            "lower_bound": lower_bound,
            "upper_bound": upper_bound,
        }
        return projected, diagnostics
    except Exception as exc:
        logger.exception(f"Failed projecting monthly series: {exc}")
        return 0.0, {}


def _project_month_total(cursor, category, target_month: str, lookback_months: int = 12):
    """Project a single month's total from historical monthly totals."""
    try:
        cursor.execute(
            """
            SELECT DATE_FORMAT(date, '%%Y-%%m') as ym, SUM(total_cost) as month_total
            FROM expenses
            WHERE category = %s
            GROUP BY DATE_FORMAT(date, '%%Y-%%m')
            ORDER BY ym DESC
            LIMIT %s
            """,
            (category, lookback_months)
        )
        rows = cursor.fetchall() or []
        if not rows:
            return 0.0

        month_map = {
            pd.to_datetime(f"{_normalize_month_key(r.get('ym'))}-01"): float(r.get('month_total') or 0.0)
            for r in rows
        }
        monthly_series = pd.Series(month_map, dtype=float).sort_index()
        projected, diagnostics = project_month_total_from_series(monthly_series, target_month)

        try:
            logger.info(
                f"Monthly projection for {category}: "
                f"last_total={float(diagnostics.get('last_total', 0.0)):.2f}, "
                f"months_ahead={int(diagnostics.get('months_ahead', 0))}, "
                f"trend={float(diagnostics.get('trend', 0.0)):.4f}, "
                f"projected={projected:.2f}, "
                f"upper_bound={float(diagnostics.get('upper_bound', projected)):.2f}"
            )
        except Exception:
            pass

        return float(projected)
    except Exception as e:
        logger.exception(f"Failed monthly projection for {category}: {e}")
        return 0.0


def _distribute_month_to_days(total, year_month: str):
    """Distribute a monthly total to each day with a gentle ramp."""
    try:
        start = pd.to_datetime(f"{_normalize_month_key(year_month)}-01")
        days = pd.date_range(start=start, end=(start + pd.offsets.MonthEnd(0)), freq="D")
        total_days = len(days)
        if total_days <= 0:
            return np.array([], dtype=float)
        base = float(total) / total_days
        ramp = np.linspace(-0.03, 0.03, total_days)
        vals = base * (1.0 + ramp)
        vals = vals * (float(total) / vals.sum())
        return vals
    except Exception:
        if total <= 0:
            return np.zeros(30, dtype=float)
        avg = float(total) / 30.0
        return np.full(30, avg, dtype=float)


def _build_daily_shape_weights(dates, costs, target_month: str):
    """Learn a light daily shape from recent history so fallback curves are not flat."""
    target_days = _days_in_month(target_month)
    if target_days <= 0:
        return np.full(30, 1.0 / 30.0, dtype=float)

    try:
        if dates is None or len(dates) == 0 or len(costs) == 0:
            raise ValueError("No historical daily data")

        df = pd.DataFrame({
            "date": pd.to_datetime(dates),
            "cost": np.array(costs, dtype=float),
        }).dropna(subset=["date"])
        recent = df.tail(min(180, len(df)))
        weekday_profile = recent.groupby(recent["date"].dt.dayofweek)["cost"].mean()
        default_weight = float(weekday_profile.mean()) if not weekday_profile.empty else 1.0

        day_index = pd.date_range(start=f"{_normalize_month_key(target_month)}-01", periods=target_days, freq="D")
        weights = []
        for idx, day in enumerate(day_index):
            weekday_weight = float(weekday_profile.get(day.dayofweek, default_weight))
            progress = idx / max(target_days - 1, 1)
            ramp = 1.0 + ((progress - 0.5) * 0.10)
            wave = 1.0 + (0.08 * np.sin((2 * np.pi * (idx + 1)) / max(target_days, 1)))
            weights.append(max(weekday_weight * ramp * wave, 0.01))

        arr = np.array(weights, dtype=float)
        total = float(arr.sum()) if arr.size else 0.0
        if total <= 0:
            raise ValueError("Non-positive learned weights")
        return arr / total
    except Exception:
        return np.array(_distribute_month_to_days(1.0, target_month), dtype=float)


def _shape_month_total(total, target_month: str, weights=None):
    target_days = _days_in_month(target_month)
    if target_days <= 0:
        return np.zeros(30, dtype=float)

    month_total = max(float(total or 0.0), 0.0)
    if month_total <= 0:
        return np.zeros(target_days, dtype=float)

    arr = np.array(weights if weights is not None else _build_daily_shape_weights([], [], target_month), dtype=float).flatten()
    if arr.size != target_days or not np.isfinite(arr).all() or float(arr.sum()) <= 0:
        arr = np.array(_distribute_month_to_days(1.0, target_month), dtype=float).flatten()
    if arr.size != target_days or float(arr.sum()) <= 0:
        arr = np.full(target_days, 1.0 / target_days, dtype=float)
    else:
        arr = arr / float(arr.sum())
    return np.array(arr * month_total, dtype=float)


def _slice_forecast_for_target_month(forecast, latest_history_month: str, target_month: str):
    """Map a 90-day horizon into the exact requested future month window."""
    target_month = _normalize_month_key(target_month)
    latest_history_month = _normalize_month_key(latest_history_month or target_month)

    arr = np.array(forecast, dtype=float).flatten()
    target_days = _days_in_month(target_month)
    if arr.size == 0:
        return np.zeros(target_days, dtype=float)

    base_month_dt = pd.to_datetime(f"{latest_history_month}-01") + pd.DateOffset(months=1)
    target_month_dt = pd.to_datetime(f"{target_month}-01")
    start_offset = max(0, (target_month_dt - base_month_dt).days)
    required = start_offset + target_days

    if arr.size < required:
        extend_len = required - arr.size
        tail_source = arr[-min(30, arr.size):] if arr.size else np.array([0.0], dtype=float)
        extension = trend_mean_forecast(tail_source, extend_len) if tail_source.size else np.zeros(extend_len, dtype=float)
        arr = np.concatenate([arr, np.array(extension, dtype=float)])

    window = np.array(arr[start_offset:start_offset + target_days], dtype=float)
    if window.size < target_days:
        pad_value = float(window[-1]) if window.size else 0.0
        window = np.pad(window, (0, target_days - window.size), mode="constant", constant_values=pad_value)

    return np.clip(window, 0, None)


def _is_flat_forecast(values, min_relative_std: float = 0.01) -> bool:
    arr = np.array(values, dtype=float).flatten()
    if arr.size <= 1:
        return True

    mean_level = float(np.mean(np.abs(arr)))
    if mean_level <= 0:
        return True

    return float(np.std(arr)) < max(1e-6, mean_level * min_relative_std)


def get_category_daily_series(db_cursor, category):
    """Daily expense totals per category. Returns full daily range with gaps filled."""
    db_cursor.execute(
        """
        SELECT date, SUM(total_cost) as day_total, AVG(quantity) as avg_qty
        FROM expenses WHERE category = %s
        GROUP BY date ORDER BY date ASC
        """,
        (category,)
    )

    rows = db_cursor.fetchall()
    if not rows:
        return [], np.array([]), np.array([])

    def _get(row, idx, key):
        if isinstance(row, dict):
            return row.get(key)
        try:
            return row[idx]
        except Exception:
            return None

    dates = pd.to_datetime([_get(r, 0, "date") for r in rows])
    costs = np.array([float(_get(r, 1, "day_total") or 0.0) for r in rows], dtype=float)
    qtys = np.array([float(_get(r, 2, "avg_qty") or 0.0) for r in rows], dtype=float)

    full_range = pd.date_range(dates.min(), dates.max(), freq="D")
    date_idx = {d.date(): i for i, d in enumerate(dates)}

    full_costs, full_qtys = [], []
    for day in full_range:
        idx = date_idx.get(day.date())
        full_costs.append(float(costs[idx]) if idx is not None else 0.0)
        full_qtys.append(float(qtys[idx]) if idx is not None else 0.0)

    return full_range.strftime("%Y-%m-%d").tolist(), np.array(full_costs, dtype=float), np.array(full_qtys, dtype=float)


def improved_forecast_pipeline(db_conn, categories=None, target_month=None, generated_by="system"):
    """Production pipeline: DB -> forecast model -> store predictions + metrics."""
    if categories is None:
        categories = [
            "Frozen Goods",
            "Beverages",
            "Condiments",
            "Toiletries",
            "Canned Goods",
            "Snacks",
        ]

    target_month = _normalize_month_key(target_month or datetime.now().strftime("%Y-%m"))
    target_days = _days_in_month(target_month)

    cursor = db_conn.cursor(dictionary=True)
    predictions = {}
    all_metrics = []
    category_results = {}

    for category in categories:
        dates, costs, qtys = get_category_daily_series(cursor, category)
        n_days = len(costs)
        model_name = "LSTM"

        monthly_series = _build_monthly_series(dates, costs)
        latest_history_month = monthly_series.index.max().strftime("%Y-%m") if not monthly_series.empty else target_month
        daily_shape_weights = _build_daily_shape_weights(dates, costs, target_month)
        projected_total, projection_diag = project_month_total_from_series(monthly_series, target_month)

        try:
            if n_days == 0:
                logger.warning(f"{category}: No historical daily data found. Returning zero forecast.")
                forecast = np.zeros(target_days, dtype=float)
                metrics = {"r2": 0.0, "rmse": 0.0, "mae": 0.0, "mape": 100.0}
                total_size = 0
                model_name = "no-history"
            else:
                try:
                    raw_forecast, results = train_lstm(costs, qtys, dates_list=dates)
                    metrics = results.get("metrics", {}) if isinstance(results, dict) else {}
                    total_size = results.get("total_size", n_days) if isinstance(results, dict) else n_days
                    model_name = results.get("model", "LSTM") if isinstance(results, dict) else "LSTM"
                    forecast = _slice_forecast_for_target_month(raw_forecast, latest_history_month, target_month)
                except Exception as ex_lstm:
                    logger.exception(f"LSTM training failed for {category}: {ex_lstm}")
                    forecast = np.zeros(target_days, dtype=float)
                    metrics = {"r2": 0.0, "rmse": 0.0, "mae": 0.0, "mape": 100.0}
                    total_size = n_days
                    model_name = "trend-fallback"

                forecast_total = float(np.sum(np.clip(forecast, 0, None)))
                forecast_is_flat = _is_flat_forecast(forecast)

                if projected_total > 0:
                    if forecast_total <= 0 or forecast_is_flat:
                        forecast = _shape_month_total(projected_total, target_month, daily_shape_weights)
                        model_name = f"{model_name}+projection"
                    else:
                        blended_total = (forecast_total * 0.72) + (projected_total * 0.28)
                        if blended_total > 0:
                            forecast = np.clip(forecast * (blended_total / forecast_total), 0, None)
                elif forecast_total <= 0:
                    recent_mean = float(np.mean(costs[-min(30, n_days):])) if n_days else 0.0
                    fallback_total = recent_mean * target_days
                    forecast = _shape_month_total(fallback_total, target_month, daily_shape_weights)
                    model_name = f"{model_name}+shaped"

            monthly_pred = float(np.sum(np.clip(forecast, 0, None)))

            if not monthly_series.empty:
                hist_mean_month = float(monthly_series.tail(6).mean())
                hist_max_month = float(monthly_series.max())
                last_month_total = float(monthly_series.iloc[-1])
            else:
                hist_mean_month = monthly_pred
                hist_max_month = monthly_pred
                last_month_total = monthly_pred

            dynamic_upper = float(projection_diag.get("upper_bound", 0.0) or 0.0)
            dynamic_lower = float(projection_diag.get("lower_bound", 0.0) or 0.0)
            upper_cap = max(last_month_total * 1.35, hist_mean_month * 1.35, dynamic_upper, 0.0)
            lower_cap = max(
                0.0,
                min(
                    last_month_total * 0.45,
                    hist_mean_month * 0.55,
                    dynamic_lower if dynamic_lower > 0 else last_month_total * 0.35,
                ),
            )

            if upper_cap > 0 and monthly_pred > upper_cap:
                logger.warning(f"Capping prediction for {category} from {monthly_pred:.2f} to upper_cap {upper_cap:.2f}")
                scale = upper_cap / monthly_pred if monthly_pred > 0 else 0.0
                forecast = np.clip(forecast * scale, 0, None)
                monthly_pred = float(upper_cap)

            if lower_cap > 0 and monthly_pred < lower_cap:
                logger.info(f"Raising tiny prediction for {category} from {monthly_pred:.2f} to lower_cap {lower_cap:.2f}")
                scale = lower_cap / monthly_pred if monthly_pred > 0 else 0.0
                if scale > 0:
                    forecast = np.clip(forecast * scale, 0, None)
                else:
                    forecast = _shape_month_total(lower_cap, target_month, daily_shape_weights)
                monthly_pred = float(lower_cap)

            predictions[category] = round(monthly_pred, 2)

            all_metrics.append({
                "category": category,
                "model_name": model_name,
                "mape": float(metrics.get("mape", 100.0)),
                "r2": float(metrics.get("r2", 0.0)),
                "rmse": float(metrics.get("rmse", 0.0)),
                "mae": float(metrics.get("mae", 0.0)),
                "sample_size": int(total_size),
                "forecast": list(np.array(forecast[:7], dtype=float)),
            })

            category_results[category] = {
                "forecast": list(np.array(forecast, dtype=float)),
                "monthly_pred": round(monthly_pred, 2),
                "metrics": {
                    "r2": float(metrics.get("r2", 0.0)),
                    "rmse": float(metrics.get("rmse", 0.0)),
                    "mae": float(metrics.get("mae", 0.0)),
                    "mape": float(metrics.get("mape", 100.0)),
                },
                "total_size": int(total_size),
                "model_type": model_name,
                "window_days": int(len(forecast)),
            }
            logger.info(
                f"{category}: produced month-aware forecast target_month={target_month} "
                f"window_days={len(forecast)} sample_size={int(total_size)} model={model_name}"
            )
        except Exception as walk_exc:
            logger.exception(f"Unexpected error processing category {category}: {walk_exc}")
            predictions[category] = 0.0
            category_results[category] = {
                "forecast": [0.0] * target_days,
                "monthly_pred": 0.0,
                "metrics": {"r2": 0.0, "rmse": 0.0, "mae": 0.0, "mape": 100.0},
                "total_size": 0,
                "model_type": "error",
                "window_days": target_days,
            }
            all_metrics.append({
                "category": category,
                "model_name": "error",
                "mape": 100.0,
                "r2": 0.0,
                "rmse": 0.0,
                "mae": 0.0,
                "sample_size": 0,
                "forecast": [],
            })

    try:
        cursor.execute("DELETE FROM predictions WHERE month = %s", (target_month,))
        logger.info(f"Saving {len(predictions)} predictions for month {target_month}")
        for cat, amt in predictions.items():
            category_mape_scores = [m["mape"] for m in all_metrics if m["category"] == cat]
            if category_mape_scores:
                mape_mean = np.mean(category_mape_scores)
                confidence = max(0.1, 1.0 - (mape_mean / 100.0))
            else:
                confidence = 0.85
            try:
                cursor.execute(
                    """
                    INSERT INTO predictions
                        (category, predicted_amount, month, confidence_score, created_at, generated_by)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (cat, amt, target_month, confidence, datetime.now(), generated_by)
                )
            except Exception as ex_pred:
                logger.exception(f"Failed to insert prediction row for {cat} month {target_month}: {ex_pred}")
    except Exception as ex_del:
        logger.exception(f"Failed to delete/insert predictions for month {target_month}: {ex_del}")

    for metric in all_metrics:
        try:
            logger.debug(f"Inserting metric row for {metric.get('category')} month {target_month}")
            cursor.execute(
                """
                INSERT INTO model_training_metrics
                    (model_name, category, target_month, r2_score, rmse, mae, mape, sample_size, generated_by)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    metric.get("model_name", "LSTM"),
                    metric.get("category"),
                    target_month,
                    metric.get("r2"),
                    metric.get("rmse"),
                    metric.get("mae"),
                    metric.get("mape"),
                    int(metric.get("sample_size") or 0),
                    generated_by,
                )
            )
        except Exception as ex_metric:
            logger.exception(f"Failed inserting metric for {metric.get('category')} month {target_month}: {ex_metric}")

    db_conn.commit()
    cursor.close()

    return category_results


def improved_forecast_pipeline_standalone(df):
    """Standalone version for tests (no DB)."""
    categories = df["category"].unique()
    results = {}

    for cat in categories:
        cat_df = df[df["category"] == cat].copy()
        if cat_df.empty:
            results[cat] = {"metrics": {"mape": 100}, "forecast": [], "monthly_pred": 0.0}
            continue

        cat_df["date"] = pd.to_datetime(cat_df["date"])
        cat_df = cat_df.sort_values("date")

        costs = cat_df["total_cost"].astype(float).values
        qtys = cat_df["quantity"].fillna(1).astype(float).values if "quantity" in cat_df.columns else np.ones(len(cat_df))
        monthly_series = (
            cat_df.set_index("date")
            .resample("MS")["total_cost"]
            .sum()
            .astype(float)
        )

        target_month = (
            (monthly_series.index.max() + pd.DateOffset(months=1)).strftime("%Y-%m")
            if not monthly_series.empty
            else datetime.now().strftime("%Y-%m")
        )
        latest_history_month = monthly_series.index.max().strftime("%Y-%m") if not monthly_series.empty else target_month
        projected_total, _diag = project_month_total_from_series(monthly_series, target_month)
        daily_weights = _build_daily_shape_weights(cat_df["date"].tolist(), costs, target_month)

        if len(cat_df) < 7:
            forecast = _shape_month_total(projected_total, target_month, daily_weights)
            metrics = {"mape": 100.0, "r2": 0.0, "rmse": 0.0, "mae": 0.0}
            total_size = len(cat_df)
        else:
            forecast_90, res = train_lstm(costs, qtys, dates_list=cat_df["date"].dt.strftime("%Y-%m-%d").tolist())
            metrics = (res.get("metrics") if isinstance(res, dict) else {}) or {}
            total_size = (res.get("total_size") if isinstance(res, dict) else len(costs)) or len(costs)
            forecast = _slice_forecast_for_target_month(forecast_90, latest_history_month, target_month)

            forecast_total = float(np.sum(np.clip(forecast, 0, None)))
            if projected_total > 0:
                if forecast_total <= 0 or _is_flat_forecast(forecast):
                    forecast = _shape_month_total(projected_total, target_month, daily_weights)
                else:
                    blended_total = (forecast_total * 0.72) + (projected_total * 0.28)
                    if blended_total > 0:
                        forecast = np.clip(forecast * (blended_total / forecast_total), 0, None)

        monthly = float(np.sum(np.clip(forecast, 0, None)))
        results[cat] = {
            "forecast": list(np.array(forecast, dtype=float)),
            "monthly_pred": monthly,
            "metrics": metrics,
            "total_size": int(total_size),
        }

    return results


if __name__ == "__main__":
    print("SmartForecast month-aware forecasting pipeline ready")
    print("Import in server.py and call improved_forecast_pipeline(db_conn)")
