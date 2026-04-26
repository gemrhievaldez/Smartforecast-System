import sys, os
sys.path.insert(0, os.path.abspath('.'))
from backend import server

res = server.build_and_store_predictions(current_user='test_user')
print('month', res.get('month'))
print('total_predicted', res.get('total_predicted'))
conn = server.get_db_connection()
cur = conn.cursor(dictionary=True)
cur.execute('SELECT COUNT(*) as cnt, SUM(predicted_amount) as total FROM predictions WHERE month=%s',(res.get('month'),))
print('preds:', cur.fetchone())
cur.execute('SELECT COUNT(*) as cnt FROM model_training_metrics WHERE target_month=%s',(res.get('month'),))
print('metrics:', cur.fetchone())
cur.close()
