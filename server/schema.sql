-- ============================================================
-- POS Kasir - Database Schema
-- Auto-initialized on first startup
-- ============================================================

CREATE DATABASE IF NOT EXISTS `pos_kasir` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `pos_kasir`;

-- Users
CREATE TABLE IF NOT EXISTS `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL,
  `username` VARCHAR(50) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `pin_code` VARCHAR(6) NOT NULL DEFAULT '000000',
  `role` ENUM('admin','kasir') NOT NULL DEFAULT 'kasir',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Store Settings
CREATE TABLE IF NOT EXISTS `store_settings` (
  `id` INT PRIMARY KEY DEFAULT 1,
  `store_name` VARCHAR(100) NOT NULL DEFAULT 'Toko Saya',
  `qris_image_path` LONGTEXT,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Products
CREATE TABLE IF NOT EXISTS `products` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `qr_code` VARCHAR(255) NOT NULL UNIQUE,
  `name` VARCHAR(200) NOT NULL,
  `selling_price` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `stock` INT NOT NULL DEFAULT 0,
  `pcs_per_box` INT NULL DEFAULT NULL,
  `box_price` DECIMAL(12,2) NULL DEFAULT NULL,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Product Price Tiers (optional package/kelipatan pricing)
CREATE TABLE IF NOT EXISTS `product_price_tiers` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `product_id` INT NOT NULL,
  `tier_label` VARCHAR(100) NOT NULL,
  `min_qty` INT NOT NULL,
  `bundle_price` DECIMAL(12,2) NOT NULL,
  UNIQUE KEY `uq_product_min_qty` (`product_id`, `min_qty`),
  FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Transactions
CREATE TABLE IF NOT EXISTS `transactions` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `invoice_number` VARCHAR(50) NOT NULL UNIQUE,
  `cashier_id` INT NOT NULL,
  `payment_method` ENUM('tunai','qris') NOT NULL DEFAULT 'tunai',
  `total_amount` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `cash_received` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `change_amount` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `status` ENUM('completed','voided') NOT NULL DEFAULT 'completed',
  `void_reason` TEXT,
  `voided_by` INT,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`cashier_id`) REFERENCES `users`(`id`),
  FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Transaction Items
CREATE TABLE IF NOT EXISTS `transaction_items` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `transaction_id` INT NOT NULL,
  `product_id` INT,
  `product_name` VARCHAR(200) NOT NULL,
  `quantity` INT NOT NULL DEFAULT 1,
  `unit_price` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `subtotal` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `pricing_note` VARCHAR(255) NULL DEFAULT NULL,
  `pricing_breakdown` JSON NULL DEFAULT NULL,
  FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`),
  FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Expenses
CREATE TABLE IF NOT EXISTS `expenses` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `amount` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `expense_date` DATE NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Daily Closings
CREATE TABLE IF NOT EXISTS `daily_closings` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `closed_by` INT NOT NULL,
  `closing_date` DATE NOT NULL,
  `total_cash_income` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `total_qris_income` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `total_income` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `total_expense` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `net_profit` DECIMAL(15,2) NOT NULL DEFAULT 0,
  `closed_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============================================================
-- Seed Data
-- ============================================================

-- Default store settings
INSERT IGNORE INTO `store_settings` (`id`, `store_name`) VALUES (1, 'Toko Saya');

-- Default Admin: username=admin, password=admin123, pin=123456
-- Default Kasir: username=kasir, password=kasir123, pin=654321
-- Passwords are bcrypt hashed (cost 10)
INSERT IGNORE INTO `users` (`name`, `username`, `password_hash`, `pin_code`, `role`) VALUES
  ('Administrator', 'admin', '$2b$10$YJMOTibvEoEAhSGM6FKFV.vAbLYOuR4cPt0tQT7FJpVT/w2eovq7a', '123456', 'admin'),
  ('Kasir Utama', 'kasir', '$2b$10$9Tp7tqTBD9RfU3bJKsR.FuMR8TGfLNvHiJRQLm8aMwGxlpnCekv4O', '654321', 'kasir');
