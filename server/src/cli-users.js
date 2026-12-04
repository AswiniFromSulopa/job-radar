// Usage:
//   npm run users                              list users
//   npm run reset-password -- <email> <new>    set a password (and sign that user out everywhere)
//   npm run make-admin -- <email>              promote a user to admin
import { query, pool, initDb } from './db.js';
import { hashPassword, checkPassword } from './auth.js';

const [cmd, email, pw] = process.argv.slice(2);
await initDb();
try {
  if (cmd === 'list') {
    const { rows } = await query('SELECT id, name, email, role, is_active, last_login_at FROM users ORDER BY id');
    console.table(rows);
  } else if (cmd === 'reset-password') {
    if (!email || !pw) throw new Error('Usage: npm run reset-password -- <email> <new password>');
    checkPassword(pw);
    const r = await query('UPDATE users SET password_hash = $2 WHERE email = lower($1) RETURNING id', [email, await hashPassword(pw)]);
    if (!r.rowCount) throw new Error(`No user with email ${email}`);
    await query('DELETE FROM sessions WHERE user_id = $1', [r.rows[0].id]);
    console.log('Password updated.');
  } else if (cmd === 'make-admin') {
    const r = await query(`UPDATE users SET role = 'admin', is_active = true WHERE email = lower($1)`, [email || '']);
    console.log(r.rowCount ? 'Done.' : `No user with email ${email}`);
  } else {
    console.log('Commands: list | reset-password <email> <new> | make-admin <email>');
  }
} catch (e) { console.error(e.message); process.exitCode = 1; }
await pool.end();
