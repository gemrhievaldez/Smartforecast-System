-- SMARTFORECAST CRITICAL DATABASE MIGRATION
-- Fixes schema issues preventing admin dashboard and user management from working
-- Date: March 18, 2026

-- 1. Add missing 'status' column to users table
-- This is blocking /api/admin/users endpoint
ALTER TABLE users 
ADD COLUMN status VARCHAR(32) DEFAULT 'active' 
AFTER is_admin;

-- 2. Add default status values to existing users
UPDATE users SET status = 'active' WHERE status IS NULL;

-- 3. Add foreign key constraints for data integrity
ALTER TABLE expenses 
ADD CONSTRAINT fk_expenses_user_id 
FOREIGN KEY (user_id) REFERENCES users(id) 
ON DELETE CASCADE;

ALTER TABLE budgets 
ADD CONSTRAINT fk_budgets_user_id 
FOREIGN KEY (user_id) REFERENCES users(id) 
ON DELETE CASCADE;

ALTER TABLE predictions 
ADD CONSTRAINT fk_predictions_user_id 
FOREIGN KEY (user_id) REFERENCES users(id) 
ON DELETE CASCADE;

-- 4. Add database indexes for performance
CREATE INDEX idx_expenses_user_category_date 
ON expenses(user_id, category, date);

CREATE INDEX idx_expenses_date 
ON expenses(date);

CREATE INDEX idx_model_metrics_category_month 
ON model_training_metrics(category, target_month);

-- 5. Make users table structure more robust
ALTER TABLE users 
MODIFY COLUMN is_admin BOOLEAN DEFAULT FALSE,
MODIFY COLUMN status VARCHAR(32) DEFAULT 'active',
ADD COLUMN last_login TIMESTAMP NULL DEFAULT NULL,
ADD COLUMN failed_login_attempts INT DEFAULT 0,
ADD COLUMN locked_until TIMESTAMP NULL DEFAULT NULL;

-- 6. Add password reset token table for secure password reset
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    token VARCHAR(64) UNIQUE NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_token (token),
    INDEX idx_user_id (user_id),
    INDEX idx_expires_at (expires_at)
);

-- 7. Verify schema is correct
SELECT 'Migration completed successfully!' as status;
SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'users';
