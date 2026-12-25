-- Special Customers (Nominee / Group Head -> Linked Customers) & Bulk Collection Batches

ALTER TABLE customers
  ADD COLUMN parent_customer_id INT UNSIGNED NULL DEFAULT NULL AFTER id,
  ADD KEY idx_customers_parent (parent_customer_id);

CREATE TABLE IF NOT EXISTS collection_batches (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_code VARCHAR(40) NOT NULL,
  nominee_customer_id INT UNSIGNED NULL DEFAULT NULL,
  payment_date DATE NOT NULL,
  payment_mode_id INT UNSIGNED NULL DEFAULT NULL,
  account_id INT UNSIGNED NULL DEFAULT NULL,
  total_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  cash_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  upi_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  accounts_count INT UNSIGNED NOT NULL DEFAULT 0,
  remarks VARCHAR(500) NULL DEFAULT NULL,
  status ENUM('posted','cancelled') NOT NULL DEFAULT 'posted',
  collected_by INT UNSIGNED NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_batch_code (batch_code),
  KEY idx_batch_nominee (nominee_customer_id),
  KEY idx_batch_date (payment_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE collections
  ADD COLUMN batch_id INT UNSIGNED NULL DEFAULT NULL AFTER loan_id,
  ADD KEY idx_collections_batch (batch_id);
