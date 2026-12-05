const router = require('express').Router();
const { query } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { dbConfig } = require('../db');

// GET /api/backup/sql (Admin only)
router.get('/sql', requireAdmin, async (req, res) => {
  try {
    const tables = ['users', 'store_settings', 'products', 'transactions', 'transaction_items', 'expenses', 'daily_closings'];
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const timestamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
    const filename = `backup_pos_${timestamp}.sql`;

    let sql = `-- POS Kasir Database Backup\n-- Generated: ${now.toISOString()}\n-- Database: ${dbConfig.database}\n\n`;
    sql += `SET FOREIGN_KEY_CHECKS=0;\n\n`;

    for (const table of tables) {
      // Get CREATE TABLE
      const [createResult] = await (await require('../db').getPool()).execute(`SHOW CREATE TABLE \`${table}\``);
      sql += `-- Table: ${table}\n`;
      sql += `DROP TABLE IF EXISTS \`${table}\`;\n`;
      sql += createResult[0]['Create Table'] + ';\n\n';

      // Get rows
      const rows = await query(`SELECT * FROM \`${table}\``);
      if (rows.length > 0) {
        const cols = Object.keys(rows[0]).map(c => `\`${c}\``).join(', ');
        for (const row of rows) {
          const vals = Object.values(row).map(v => {
            if (v === null) return 'NULL';
            if (v instanceof Date) return `'${v.toISOString().slice(0, 19).replace('T', ' ')}'`;
            if (typeof v === 'string') return `'${v.replace(/'/g, "''").replace(/\\/g, '\\\\')}'`;
            return v;
          }).join(', ');
          sql += `INSERT INTO \`${table}\` (${cols}) VALUES (${vals});\n`;
        }
        sql += '\n';
      }
    }

    sql += `SET FOREIGN_KEY_CHECKS=1;\n`;

    res.setHeader('Content-Type', 'application/sql');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(sql);
  } catch (e) {
    res.status(500).json({ message: e.message });
  }
});

module.exports = router;
