import sys
import os
sys.path.insert(0, os.path.abspath('.'))
from backend import server

if __name__ == '__main__':
    print('Calling build_and_store_predictions()')
    res = server.build_and_store_predictions(current_user='test_user')
    print('--- RESULT ---')
    print('month:', res.get('month'))
    print('total_predicted:', res.get('total_predicted'))
    print('generated_at:', res.get('generated_at'))
    print('evaluation_metrics_count:', len(res.get('evaluation_metrics', [])))
    print('\nDone.')
    # Quick DB check for predictions and metrics for that month
    try:
        month = res.get('month')
        conn = server.get_db_connection()
        cur = conn.cursor(dictionary=True)
        cur.execute('SELECT COUNT(*) as cnt, SUM(predicted_amount) as total FROM predictions WHERE month = %s', (month,))
        pr = cur.fetchone() or {}
        print('\nPredictions table for', month, ':', pr)
        cur.execute('SELECT COUNT(*) as cnt FROM model_training_metrics WHERE target_month = %s', (month,))
        mr = cur.fetchone() or {}
        print('Model metrics rows for', month, ':', mr)
        cur.close()
    except Exception as e:
        print('DB check failed:', e)
