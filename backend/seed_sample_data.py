#!/usr/bin/env python
"""Seed sample data for SmartForecast"""
import mysql.connector
import random
from datetime import datetime, timedelta

DB_PASSWORD = "Zaine#2026"

def seed_data():
    conn = mysql.connector.connect(
        host='localhost',
        user='root',
        password=DB_PASSWORD,
        database='smartforecast'
    )
    cursor = conn.cursor()
    
    # Check if we already have expenses
    cursor.execute("SELECT COUNT(*) FROM expenses")
    count = cursor.fetchone()[0]
    
    if count > 0:
        print(f"Database already has {count} expenses. Skipping seed.")
        cursor.close()
        conn.close()
        return
    
    # Sample expenses data
    categories = ["Frozen Goods", "Beverages", "Condiments", "Toiletries", "Canned Goods", "Snacks"]
    products = {
        "Frozen Goods": ["Magnolia Chicken Whole", "Sweetcorn Kernels", "Fisherman's Choice", "Pancit Canton"],
        "Beverages": ["Coca-Cola 500ml", "Sprite 1L", "Royal Tea", "Milo"],
        "Condiments": ["Maggie Soy Sauce", "Silver Swan Vinegar", "Knorr Liquid Seasoning", "Datu Puti"],
        "Toiletries": ["Safeguard Soap", "Colgate Toothpaste", "Head & Shoulders", "Palmolive Shampoo"],
        "Canned Goods": ["Century Tuna 155g", "San Marino Corned Beef", "Lychee Fruit Cocktail", "Green Pea"],
        "Snacks": ["Lucky Me Noodles", "Piattos Cheese 85g", "Chippy", "Oreo Cookies"]
    }
    
    # Generate expenses for the last 30 days
    base_date = datetime.now() - timedelta(days=30)
    
    print("Seeding sample expenses data...")
    for i in range(50):
        category = random.choice(categories)
        product = random.choice(products[category])
        quantity = random.randint(5, 100)
        unit_price = random.uniform(10, 200)
        total_cost = round(quantity * unit_price, 2)
        date = (base_date + timedelta(days=random.randint(0, 30))).strftime('%Y-%m-%d')
        
        cursor.execute(
            "INSERT INTO expenses (date, product_name, category, quantity, total_cost) VALUES (%s, %s, %s, %s, %s)",
            (date, product, category, quantity, total_cost)
        )
    
    conn.commit()
    
    # Add some budgets
    print("Seeding sample budgets data...")
    for category in categories:
        budgeted = random.uniform(5000, 15000)
        actual = budgeted * random.uniform(0.7, 1.3)
        cursor.execute(
            "INSERT INTO budgets (month, category, budgeted_amount, actual_amount) VALUES (%s, %s, %s, %s)",
            ("2025-05", category, round(budgeted, 2), round(actual, 2))
        )
    
    conn.commit()
    
    # Add some predictions
    print("Seeding sample predictions data...")
    for category in categories:
        predicted = random.uniform(5000, 15000)
        cursor.execute(
            "INSERT INTO predictions (category, predicted_amount, month, confidence_score, created_at) VALUES (%s, %s, %s, %s, %s)",
            (category, round(predicted, 2), "2025-05", 0.85, datetime.now())
        )
    
    conn.commit()
    
    cursor.close()
    conn.close()
    print("Sample data seeded successfully!")

if __name__ == '__main__':
    seed_data()
