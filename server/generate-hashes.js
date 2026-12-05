// Run this once to generate the correct bcrypt hashes for schema.sql seed data
// Usage: node server/generate-hashes.js
const bcrypt = require('bcryptjs');

async function main() {
  const adminHash = await bcrypt.hash('admin123', 10);
  const kasirHash = await bcrypt.hash('kasir123', 10);
  console.log('Admin hash:', adminHash);
  console.log('Kasir hash:', kasirHash);
  console.log('\nSQL INSERT:');
  console.log(`INSERT IGNORE INTO \`users\` (\`name\`, \`username\`, \`password_hash\`, \`pin_code\`, \`role\`) VALUES`);
  console.log(`  ('Administrator', 'admin', '${adminHash}', '123456', 'admin'),`);
  console.log(`  ('Kasir Utama', 'kasir', '${kasirHash}', '654321', 'kasir');`);
}
main();
