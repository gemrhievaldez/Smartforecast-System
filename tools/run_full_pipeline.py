import sys, os
sys.path.insert(0, os.path.abspath('backend'))
# Ensure project root is also on path
sys.path.insert(0, os.path.abspath('.'))
import traceback
try:
    import backend.server as server
except Exception:
    print('Failed importing backend.server:')
    traceback.print_exc()
    raise

print('Calling build_and_store_predictions with backend on sys.path...')
res = server.build_and_store_predictions(current_user='test_user')
print('--- RESULT ---')
print('month:', res.get('month'))
print('total_predicted:', res.get('total_predicted'))
print('evaluation_metrics_count:', len(res.get('evaluation_metrics', [])))

# DB checks
try:
    conn = server.get_db_connection()
    cur = conn.cursor(dictionary=True)
    cur.execute('SELECT COUNT(*) as cnt, SUM(predicted_amount) as total FROM predictions WHERE month = %s', (res.get('month'),))
    print('Predictions table:', cur.fetchone())
    cur.execute('SELECT COUNT(*) as cnt FROM model_training_metrics WHERE target_month = %s', (res.get('month'),))
    print('Model metrics rows:', cur.fetchone())
    cur.close()
except Exception:
    print('DB check failed:')
    traceback.print_exc()
