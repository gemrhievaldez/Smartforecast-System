import pandas as pd
import os

# Create sample data for the template
sample_data = [
    {'date': '2025-04-01', 'product_name': 'Coca-Cola 500ml', 'category': 'Beverages', 'quantity': 50, 'total_cost': 900.00},
    {'date': '2025-04-02', 'product_name': 'Lucky Me Noodles', 'category': 'Snacks', 'quantity': 100, 'total_cost': 1200.00},
    {'date': '2025-04-03', 'product_name': 'Magnolia Chicken Whole', 'category': 'Frozen Goods', 'quantity': 10, 'total_cost': 1500.00},
    {'date': '2025-04-04', 'product_name': 'Century Tuna 155g', 'category': 'Canned Goods', 'quantity': 75, 'total_cost': 2400.00},
    {'date': '2025-04-05', 'product_name': 'Piattos Cheese 85g', 'category': 'Snacks', 'quantity': 60, 'total_cost': 1170.00},
    {'date': '2025-04-06', 'product_name': 'Sprite 1L', 'category': 'Beverages', 'quantity': 12, 'total_cost': 2304.00}
]

# Create DataFrame
df = pd.DataFrame(sample_data)

# Save as Excel file
template_path = os.path.join(os.path.dirname(__file__), '..', 'Frontend', 'src', 'user', 'assets', 'expense_template.xlsx')
df.to_excel(template_path, index=False)

print(f"Expense template created at: {template_path}")
