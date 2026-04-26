import sys, os, traceback
sys.path.insert(0, os.path.abspath('backend'))
sys.path.insert(0, os.path.abspath('.'))
try:
    import improved_forecasting
    print('Imported improved_forecasting, AVAILABLE=', getattr(improved_forecasting, 'IMPROVED_FORECASTING_AVAILABLE', None))
    from backend import server
    conn = server.get_db_connection()
    try:
        res = improved_forecasting.improved_forecast_pipeline(db_conn=conn, categories=None, target_month=None, generated_by='tester')
        print('Pipeline returned:', res)
    except Exception as e:
        print('Pipeline raised exception:')
        traceback.print_exc()
except Exception:
    print('Import or setup failed:')
    traceback.print_exc()
