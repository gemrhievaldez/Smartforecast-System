import os
from dotenv import load_dotenv
import mysql.connector
import json

load_dotenv(dotenv_path=os.path.join(os.path.dirname(__file__), '.env'))
DB_HOST = os.getenv('DB_HOST', 'localhost')
DB_USER = os.getenv('DB_USER')
DB_PASSWORD = os.getenv('DB_PASSWORD')
DB_NAME = os.getenv('DB_NAME')

print('Connecting to DB', DB_HOST, DB_USER, DB_NAME)
cnx = mysql.connector.connect(host=DB_HOST, user=DB_USER, password=DB_PASSWORD, database=DB_NAME)
cur = cnx.cursor(dictionary=True)
print('\n-- TABLE STRUCTURE --')
cur.execute('DESCRIBE predictions')
cols = cur.fetchall()
for c in cols:
    print(c)

print('\n-- LATEST ROWS --')
try:
    cur.execute('SELECT * FROM predictions ORDER BY generated_at DESC LIMIT 5')
    rows = cur.fetchall()
except Exception as e:
    print('Select error:', e)
    rows = []
if not rows:
    print('No rows in predictions')
else:
    for r in rows:
        print('--- ROW ---')
        for k,v in r.items():
            if k == 'predictions':
                print(k, type(v), v[:200] if v else v)
            else:
                print(k, v)
cur.close()
cnx.close()
