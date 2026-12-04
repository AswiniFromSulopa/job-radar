import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { query } from './db.js';

const scrypt = promisify(scryptCb);
export const COOKIE = 'jr_session';
const SESSION_DAYS = 30;
export const ROLES = ['admin', 'sales'];

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const wrap = (fn) => (req, res, next) => fn(req, res, next).catch((e) => res.status(e.status || 500).json({ error: e.message }));

// ---------- passwords ----------
export async function hashPassword(pw) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
const DUMMY = hashPassword('not-a-real-password'); // unknown emails cost the same time as wrong passwords
export async function verifyPassword(pw, stored) {
  const [s, h] = (stored ?? (await DUMMY)).split(':');
  const expected = Buffer.from(h, 'hex');
  const actual = await scrypt(pw, Buffer.from(s, 'hex'), expected.length);
  return timingSafeEqual(actual, expected) && stored != null;
}
export function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  if (pw.length > 128) throw new HttpError(400, 'Password is too long');
}

// ---------- sessions ----------
const sha = (t) => createHash('sha256').update(t).digest('hex');
const secure = () => /^https:/i.test(process.env.APP_URL || '');
const cookieOf = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split(/=(.*)/s).slice(0, 2)).filter(([k]) => k));

async function startSession(res, userId) {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await query('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1,$2,$3)', [userId, sha(token), expires]);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secure(), path: '/', expires });
  await query('DELETE FROM sessions WHERE expires_at < now()');
}

export const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, role: u.role, is_active: u.is_active,
  sender_account_id: u.sender_account_id, sender_email: u.sender_email, last_login_at: u.last_login_at, created_at: u.created_at,
});

// Fills req.user (or null) from the session cookie.
export async function attachUser(req, _res, next) {
  req.user = null;
  const token = cookieOf(req)[COOKIE];
  if (token) {
    const { rows: [u] } = await query(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active`, [sha(token)]);
    req.user = u || null;
  }
  next();
}

export const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please sign in' }));
export const requireAdmin = (req, res, next) => (!req.user ? res.status(401).json({ error: 'Please sign in' })
  : req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Only an admin can do this' }));
export const isAdmin = (req) => req.user?.role === 'admin';

// ---------- login throttling (per email + IP, in memory) ----------
const fails = new Map();
const WINDOW = 15 * 60 * 1000, MAX_FAILS = 8;
const throttleKey = (req, email) => `${req.ip}|${email}`;
function throttled(key) {
  const f = (fails.get(key) || []).filter((t) => Date.now() - t < WINDOW);
  fails.set(key, f);
  return f.length >= MAX_FAILS;
}

// ---------- routes ----------
export const authApi = Router();
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// Tells the login screen whether to show "create the first admin" or "sign in".
authApi.get('/status', wrap(async (_req, res) => {
  const { rows: [r] } = await query('SELECT count(*)::int n FROM users');
  res.json({ needsSetup: r.n === 0 });
}));

// Creates the first admin. Only works while there are no users at all.
authApi.post('/setup', wrap(async (req, res) => {
  const { rows: [r] } = await query('SELECT count(*)::int n FROM users');
  if (r.n) throw new HttpError(409, 'Setup is already done. Sign in instead.');
  const name = str(req.body?.name), email = str(req.body?.email).toLowerCase();
  if (!name) throw new HttpError(400, 'Enter your name');
  if (!isEmail(email)) throw new HttpError(400, 'Enter a valid email address');
  checkPassword(req.body?.password);
  const { rows: [u] } = await query(`INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,'admin') RETURNING *`, [name, email, await hashPassword(req.body.password)]);
  await startSession(res, u.id);
  res.status(201).json(publicUser(u));
}));

authApi.post('/login', wrap(async (req, res) => {
  const email = str(req.body?.email).toLowerCase(), pw = String(req.body?.password ?? '');
  const key = throttleKey(req, email);
  if (throttled(key)) throw new HttpError(429, 'Too many failed attempts. Try again in a few minutes.');
  const { rows: [u] } = await query('SELECT * FROM users WHERE email = $1', [email]);
  const ok = await verifyPassword(pw, u?.password_hash ?? null);
  if (!ok || !u.is_active) {
    fails.set(key, [...(fails.get(key) || []), Date.now()]);
    throw new HttpError(401, u && !u.is_active && ok ? 'This account is switched off. Ask an admin.' : 'Wrong email or password');
  }
  fails.delete(key);
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [u.id]);
  await startSession(res, u.id);
  res.json(publicUser(u));
}));

authApi.post('/logout', wrap(async (req, res) => {
  const token = cookieOf(req)[COOKIE];
  if (token) await query('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));

authApi.get('/me', attachUser, (req, res) => (req.user ? res.json(publicUser(req.user)) : res.status(401).json({ error: 'Not signed in' })));

authApi.post('/password', attachUser, requireUser, wrap(async (req, res) => {
  const { current, next } = req.body || {};
  if (!(await verifyPassword(String(current ?? ''), req.user.password_hash))) throw new HttpError(400, 'Current password is wrong');
  checkPassword(next);
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, await hashPassword(next)]);
  // Sign out every other device.
  const token = cookieOf(req)[COOKIE];
  await query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, sha(token || '')]);
  res.json({ ok: true });
}));

// ---------- user management (admin) ----------
export const usersApi = Router();
usersApi.use(requireAdmin);

usersApi.get('/', wrap(async (_req, res) => {
  const { rows } = await query(
    `SELECT u.*, a.label AS sender_label FROM users u LEFT JOIN mail_accounts a ON a.id = u.sender_account_id ORDER BY u.role, lower(u.name)`);
  res.json(rows.map((u) => ({ ...publicUser(u), sender_label: u.sender_label })));
}));

async function senderFields(accountId, email) {
  if (!accountId) return { sender_account_id: null, sender_email: null };
  const { rows: [a] } = await query('SELECT * FROM mail_accounts WHERE id = $1', [Number(accountId)]);
  if (!a) throw new HttpError(400, 'That mailbox does not exist');
  if (a.provider === 'google') {
    const want = str(email).toLowerCase() || a.google_email;
    const al = (a.aliases || []).find((x) => x.email === want);
    if (!al || !al.verified) throw new HttpError(400, `${want} is not a verified "Send mail as" address of ${a.google_email}`);
    return { sender_account_id: a.id, sender_email: want };
  }
  return { sender_account_id: a.id, sender_email: a.from_email };
}

usersApi.post('/', wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name), email = str(b.email).toLowerCase(), role = ROLES.includes(b.role) ? b.role : 'sales';
  if (!name) throw new HttpError(400, 'Enter a name');
  if (!isEmail(email)) throw new HttpError(400, 'Enter a valid email address');
  checkPassword(b.password);
  if ((await query('SELECT 1 FROM users WHERE email = $1', [email])).rowCount) throw new HttpError(409, 'A user with this email already exists');
  const s = await senderFields(b.senderAccountId, b.senderEmail);
  const { rows: [u] } = await query(
    `INSERT INTO users (name, email, password_hash, role, sender_account_id, sender_email) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [name, email, await hashPassword(b.password), role, s.sender_account_id, s.sender_email]);
  res.status(201).json(publicUser(u));
}));

// Never leave the app without an active admin.
async function otherAdmins(excludeId) {
  const { rows: [r] } = await query(`SELECT count(*)::int n FROM users WHERE role = 'admin' AND is_active AND id <> $1`, [excludeId]);
  return r.n;
}

usersApi.patch('/:id', wrap(async (req, res) => {
  const uid = Number(req.params.id), b = req.body || {};
  const { rows: [u] } = await query('SELECT * FROM users WHERE id = $1', [uid]);
  if (!u) throw new HttpError(404, 'User not found');
  const sets = [], vals = [uid];
  const set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };

  if (b.name !== undefined) { if (!str(b.name)) throw new HttpError(400, 'Enter a name'); set('name', str(b.name)); }
  if (b.email !== undefined) {
    const e = str(b.email).toLowerCase();
    if (!isEmail(e)) throw new HttpError(400, 'Enter a valid email address');
    if (e !== u.email && (await query('SELECT 1 FROM users WHERE email = $1', [e])).rowCount) throw new HttpError(409, 'A user with this email already exists');
    set('email', e);
  }
  const newRole = b.role !== undefined ? (ROLES.includes(b.role) ? b.role : u.role) : u.role;
  const newActive = b.isActive !== undefined ? !!b.isActive : u.is_active;
  if (u.role === 'admin' && u.is_active && (newRole !== 'admin' || !newActive) && !(await otherAdmins(uid))) throw new HttpError(409, 'At least one active admin is required');
  if (uid === req.user.id && !newActive) throw new HttpError(409, 'You cannot switch off your own account');
  if (newRole !== u.role) set('role', newRole);
  if (newActive !== u.is_active) set('is_active', newActive);
  if (b.password) { checkPassword(b.password); set('password_hash', await hashPassword(b.password)); }
  if (b.senderAccountId !== undefined) {
    const s = await senderFields(b.senderAccountId, b.senderEmail);
    set('sender_account_id', s.sender_account_id); set('sender_email', s.sender_email);
  }
  if (!sets.length) return res.json(publicUser(u));
  const { rows: [out] } = await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
  // A changed password, role or switched-off account ends their other sessions.
  if (b.password || newRole !== u.role || !newActive) await query('DELETE FROM sessions WHERE user_id = $1', [uid]);
  res.json(publicUser(out));
}));
