# Local test for improved_forecasting pipeline (standalone)
import pandas as pd
import numpy as np
from improved_forecasting import improved_forecast_pipeline_standalone

# Create sample data with duplicate dates for each of the six categories
categories = ['Frozen Goods','Beverages','Condiments','Toiletries','Canned Goods','Snacks']
rows = []
base_dates = pd.date_range(end='2025-11-30', periods=60, freq='D')
for cat in categories:
    for d in base_dates:
        # create two entries on some dates to simulate duplicates
        amount = np.random.rand() * 100
        rows.append({'date': d.strftime('%Y-%m-%d'), 'category': cat, 'total_cost': amount, 'quantity': 1})
        # duplicate on every 7th day
        if d.day % 7 == 0:
            rows.append({'date': d.strftime('%Y-%m-%d'), 'category': cat, 'total_cost': amount * 0.5, 'quantity': 1})

# Build DataFrame
df = pd.DataFrame(rows)
# Simulate pre-aggregation as DB would do: sum total_cost per date+category
agg = df.groupby(['category','date'], as_index=False).agg({'total_cost':'sum','quantity':'sum'})

print('Input rows:', len(df), 'Aggregated rows:', len(agg))

results = improved_forecast_pipeline_standalone(agg)

print('\nResults summary:')
for cat, res in results.items():
    print(f"Category: {cat} | forecast_len={len(res.get('forecast',[]))} | monthly_pred={res.get('monthly_pred')}")

print('\nTest complete')
