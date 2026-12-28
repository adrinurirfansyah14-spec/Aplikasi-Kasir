const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

// Load config from config.json (next to exe) or .env fallback
let config = {};
const configPaths = [
  process.env.CONFIG_DIR ? path.join(process.env.CONFIG_DIR, 'config.json') : null,
  path.join(path.dirname(process.execPath), 'config.json'),
  path.join(process.cwd(), 'config.json'),
  path.join(__dirname, '../config.json'),
].filter(Boolean);

for (const cfgPath of configPaths) {
  if (fs.existsSync(cfgPath)) {
    try {
      config = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      break;
    } catch (e) {}
  }
}

require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const dbConfig = {
  host: config.DB_HOST || process.env.DB_HOST || '127.0.0.1',
  port: parseInt(config.DB_PORT || process.env.DB_PORT || '3306'),
  user: config.DB_USER || process.env.DB_USER || 'root',
  password: config.DB_PASSWORD || process.env.DB_PASSWORD || '',
  database: config.DB_NAME || process.env.DB_NAME || 'pos_kasir',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  multipleStatements: true,
};

let pool = null;

async function getPool() {
  if (!pool) {
    pool = mysql.createPool(dbConfig);
  }
  return pool;
}

async function initializeDatabase() {
  const bcrypt = require('bcryptjs');

  // First connect without selecting a database to create it if needed
  const tempPool = mysql.createPool({
    ...dbConfig,
    database: undefined,
    multipleStatements: false,
  });

  try {
    const conn = await tempPool.getConnection();
    // Create DB if not exists
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${dbConfig.database}\``);

    // Create tables
    const createStatements = [
      `CREATE TABLE IF NOT EXISTS \`users\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`name\` VARCHAR(100) NOT NULL,
        \`username\` VARCHAR(50) NOT NULL UNIQUE,
        \`password_hash\` VARCHAR(255) NOT NULL,
        \`pin_code\` VARCHAR(6) NOT NULL DEFAULT '000000',
        \`role\` ENUM('admin','kasir') NOT NULL DEFAULT 'kasir',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`store_settings\` (
        \`id\` INT PRIMARY KEY DEFAULT 1,
        \`store_name\` VARCHAR(100) NOT NULL DEFAULT 'Toko Saya',
        \`qris_image_path\` LONGTEXT,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`products\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`qr_code\` VARCHAR(255) NOT NULL UNIQUE,
        \`name\` VARCHAR(200) NOT NULL,
        \`selling_price\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`stock\` INT NOT NULL DEFAULT 0,
        \`pcs_per_box\` INT NULL DEFAULT NULL,
        \`box_price\` DECIMAL(12,2) NULL DEFAULT NULL,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`product_price_tiers\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`product_id\` INT NOT NULL,
        \`tier_label\` VARCHAR(100) NOT NULL,
        \`min_qty\` INT NOT NULL,
        \`bundle_price\` DECIMAL(12,2) NOT NULL,
        UNIQUE KEY \`uq_product_min_qty\` (\`product_id\`, \`min_qty\`),
        FOREIGN KEY (\`product_id\`) REFERENCES \`products\`(\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`transactions\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`invoice_number\` VARCHAR(50) NOT NULL UNIQUE,
        \`cashier_id\` INT NOT NULL,
        \`payment_method\` ENUM('tunai','qris') NOT NULL DEFAULT 'tunai',
        \`total_amount\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`cash_received\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`change_amount\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`status\` ENUM('completed','voided') NOT NULL DEFAULT 'completed',
        \`void_reason\` TEXT,
        \`voided_by\` INT,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (\`cashier_id\`) REFERENCES \`users\`(\`id\`),
        FOREIGN KEY (\`voided_by\`) REFERENCES \`users\`(\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`transaction_items\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`transaction_id\` INT NOT NULL,
        \`product_id\` INT,
        \`product_name\` VARCHAR(200) NOT NULL,
        \`quantity\` INT NOT NULL DEFAULT 1,
        \`unit_price\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`subtotal\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`discount_amount\` DECIMAL(12,2) NOT NULL DEFAULT 0,
        \`pricing_note\` VARCHAR(255) NULL DEFAULT NULL,
        \`pricing_breakdown\` JSON NULL DEFAULT NULL,
        FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`),
        FOREIGN KEY (\`product_id\`) REFERENCES \`products\`(\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`expenses\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`user_id\` INT NOT NULL,
        \`description\` VARCHAR(255) NOT NULL,
        \`amount\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`expense_date\` DATE NOT NULL,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`daily_closings\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`closed_by\` INT NOT NULL,
        \`closing_date\` DATE NOT NULL,
        \`total_cash_income\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`total_qris_income\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`total_income\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`total_expense\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`net_profit\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`closed_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (\`closed_by\`) REFERENCES \`users\`(\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ];

    for (const stmt of createStatements) {
      try { await conn.query(stmt); } catch (e) { console.warn('Table warn:', e.message); }
    }

    // Safe conditional ALTER TABLE migrations for existing databases (never drop/wipe data)
    async function ensureColumn(tableName, columnName, columnDefSql) {
      const [cols] = await conn.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [dbConfig.database, tableName, columnName]
      );
      if (cols.length === 0) {
        await conn.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDefSql}`);
        console.log(`✅ Added column ${tableName}.${columnName}`);
      }
    }

    await ensureColumn('products', 'pcs_per_box', 'INT NULL DEFAULT NULL');
    await ensureColumn('products', 'box_price', 'DECIMAL(12,2) NULL DEFAULT NULL');
    await ensureColumn('transaction_items', 'discount_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0');
    await ensureColumn('transaction_items', 'pricing_note', 'VARCHAR(255) NULL DEFAULT NULL');
    await ensureColumn('transaction_items', 'pricing_breakdown', 'JSON NULL DEFAULT NULL');

    // Seed default store settings
    try {
      await conn.query(`INSERT IGNORE INTO \`store_settings\` (\`id\`, \`store_name\`) VALUES (1, 'Toko Saya')`);
    } catch (e) {}

    // Seed default users (only if users table is empty)
    const [userCount] = await conn.query('SELECT COUNT(*) as cnt FROM users');
    if (userCount[0].cnt === 0) {
      const adminHash = await bcrypt.hash('admin123', 10);
      const kasirHash = await bcrypt.hash('kasir123', 10);
      await conn.query(
        `INSERT INTO users (name, username, password_hash, pin_code, role) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
        ['Administrator', 'admin', adminHash, '123456', 'admin',
         'Kasir Utama', 'kasir', kasirHash, '654321', 'kasir']
      );
      console.log('✅ Default users seeded (admin/admin123, kasir/kasir123)');
    }

    conn.release();
    console.log('✅ Database initialized successfully');
  } finally {
    await tempPool.end();
  }
}

async function query(sql, params = []) {
  const p = await getPool();
  const [rows] = await p.execute(sql, params);
  return rows;
}

async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

module.exports = { getPool, initializeDatabase, query, queryOne, dbConfig };
