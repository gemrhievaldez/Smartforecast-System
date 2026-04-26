import traceback
try:
    import improved_forecasting
    print('IMPORT_OK: improved_forecasting imported successfully')
    print('IMPROVED_FORECASTING_AVAILABLE=', getattr(improved_forecasting, 'IMPROVED_FORECASTING_AVAILABLE', 'UNKNOWN'))
except Exception as e:
    print('IMPORT_FAILED')
    traceback.print_exc()
