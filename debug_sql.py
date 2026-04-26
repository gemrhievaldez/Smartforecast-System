#!/usr/bin/env python
import mysql.connector, json
from datetime import datetime

DB_HOST='localhost'
DB_USER='root'
DB_PASSWORD='Zaine#2026'
DB_NAME='smartforecast'

cnx = mysql.connector.connect(host=DB_HOST, user=DB_USER, password=DB_PASSWORD, database=DB_NAME)
cur = cnx.cursor()
# Get last 6 months per-category totals
query = '''
SELECT DATE_FORMAT(date, '%Y-%m') as ym, category, SUM(total_cost) as total
FROM expenses
GROUP BY ym, category
ORDER BY ym DESC
LIMIT 500
'''
cur.execute(query)
rows = cur.fetchall()
# Build dict ym -> {category: total}
from collections import defaultdict
data = defaultdict(lambda: {})
for ym, cat, total in rows:
    data[ym][cat] = float(total)

print(json.dumps(data, indent=2))
cur.close()
cnx.close()
