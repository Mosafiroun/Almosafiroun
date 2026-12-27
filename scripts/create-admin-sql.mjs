// Helper CLI: generate an INSERT SQL statement for an admin user using PBKDF2-SHA256
// Usage: node scripts/create-admin-sql.mjs admin "مدير النظام" "StrongPass123!"
import { hashPassword } from '../src/auth.js';

const [, , username = 'admin', displayName = 'مدير النظام', password] = process.argv;
if (!password || password.length < 6) {
  console.error('Usage: node scripts/create-admin-sql.mjs <username> "<displayName>" <password>');
  process.exit(1);
}
const { hash, salt } = await hashPassword(password);
const esc = (s) => String(s).replace(/'/g, "''");
console.log(
  `INSERT INTO users (username, display_name, role, salary_label, password_hash, password_salt) VALUES ('${esc(username.toLowerCase())}', '${esc(displayName)}', 'ADMIN', '—', '${hash}', '${salt}');`
);
