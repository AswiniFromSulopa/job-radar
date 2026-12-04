import { Router } from 'express';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { query, pool } from '../db.js';
import { decrypt, encrypt, readUnsubToken, unsubToken } from './crypto.js';
import { appUrl, authUrl, exchangeCode, GMAIL_SEND_SCOPE, GMAIL_SETTINGS_SCOPE, googleConfigured, listAliases, revokeToken, userEmail } from './google.js';
import { classifyError, sendMail, verifyAccount } from './mailer.js';
import { composeHtml, contactVars, htmlToText, render, VARIABLES } from './template.js';
import { contactWhere } from './filters.js';
import { wakeWorker } from './worker.js';
import { isAdmin, requireAdmin } from '../auth.js';

export const mailApi = Router();

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => res.status(e.status || 500).json({ error: e.message }));
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const id = (req) => Number(req.params.id);

const MAX_FILE = 10 * 1024 * 1024;
const MAX_FILES = 5;
const BLOCKED = /\.(exe|bat|cmd|com|scr|pif|msi|msp|js|jse|vbs|vbe|wsf|wsh|ps1|jar|lnk|dll|reg|apk|hta|cpl)$/i;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE } });

const HOUR = 3600 * 1000;
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// ---------- accounts (mailboxes) ----------
const publicAccount = (a, sent = { day: 0, hour: 0 }) => {
  const { password_enc, refresh_token_enc, ...rest } = a;
  return { ...rest, connected: !!refresh_token_enc, hasPassword: !!password_enc, sent };
};

async function sentCounts(accountId) {
  const { rows: [c] } = await query(
    `SELECT count(*) FILTER (WHERE j.sent_at >= now() - interval '24 hours')::int AS day,
            count(*) FILTER (WHERE j.sent_at >= now() - interval '1 hour')::int AS hour
     FROM email_jobs j JOIN campaigns c ON c.id = j.campaign_id WHERE c.account_id = $1 AND j.status = 'sent'`, [accountId]);
  return c;
}

const getAccount = async (accountId) => {
  const { rows } = await query('SELECT * FROM mail_accounts WHERE id = $1', [accountId]);
  if (!rows[0]) throw new HttpError(404, 'Mailbox not found');
  return rows[0];
};

mailApi.get('/config', wrap(async (_req, res) => {
  res.json({ googleConfigured: googleConfigured(), appUrl: appUrl(), variables: VARIABLES });
}));

// Admins see every mailbox. A salesperson only sees the one they were assigned, and nothing about its login.
mailApi.get('/accounts', wrap(async (req, res) => {
  if (isAdmin(req)) {
    const { rows } = await query('SELECT * FROM mail_accounts ORDER BY id');
    return res.json(await Promise.all(rows.map(async (a) => publicAccount(a, await sentCounts(a.id)))));
  }
  if (!req.user.sender_account_id) return res.json([]);
  const { rows: [a] } = await query('SELECT * FROM mail_accounts WHERE id = $1', [req.user.sender_account_id]);
  if (!a) return res.json([]);
  const p = publicAccount(a, await sentCounts(a.id));
  res.json([{
    id: p.id, provider: p.provider, label: p.label, from_name: p.from_name, from_email: req.user.sender_email || p.from_email, google_email: req.user.sender_email || p.google_email,
    aliases: [], daily_limit: p.daily_limit, hourly_limit: p.hourly_limit, min_delay_sec: p.min_delay_sec, max_delay_sec: p.max_delay_sec,
    is_active: p.is_active, connected: p.connected, sent: p.sent,
  }]);
}));

function accountFields(b, partial = false) {
  const out = {};
  const set = (k, v) => { if (v !== undefined) out[k] = v; };
  const num = (v, min, max) => (v === undefined || v === '' ? undefined : Math.min(max, Math.max(min, Number(v) || min)));
  set('label', b.label !== undefined ? str(b.label) : undefined);
  set('host', b.host !== undefined ? str(b.host) : undefined);
  set('port', num(b.port, 1, 65535));
  set('secure', b.secure === undefined ? undefined : !!b.secure);
  set('username', b.username !== undefined ? str(b.username) : undefined);
  set('from_name', b.fromName !== undefined ? str(b.fromName) : undefined);
  set('from_email', b.fromEmail !== undefined ? str(b.fromEmail).toLowerCase() : undefined);
  set('daily_limit', num(b.dailyLimit, 1, 2000));
  set('hourly_limit', num(b.hourlyLimit, 1, 500));
  set('min_delay_sec', num(b.minDelaySec, 0, 3600));
  set('max_delay_sec', num(b.maxDelaySec, 0, 3600));
  set('is_active', b.isActive === undefined ? undefined : !!b.isActive);
  if (b.password) out.password_enc = encrypt(String(b.password));
  if (out.from_email && !isEmail(out.from_email)) throw new HttpError(400, 'Enter a valid "From" email address');
  if (!partial) {
    for (const k of ['label', 'host', 'username', 'from_email']) if (!out[k]) throw new HttpError(400, `${k.replace('_', ' ')} is required`);
    if (!out.password_enc) throw new HttpError(400, 'Password is required');
  }
  return out;
}

mailApi.post('/accounts', requireAdmin, wrap(async (req, res) => {
  const f = accountFields(req.body || {});
  const cols = Object.keys(f);
  const { rows } = await query(`INSERT INTO mail_accounts (provider, ${cols.join(',')}) VALUES ('smtp', ${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, Object.values(f));
  res.status(201).json(publicAccount(rows[0]));
}));

mailApi.patch('/accounts/:id', requireAdmin, wrap(async (req, res) => {
  await getAccount(id(req));
  const f = accountFields(req.body || {}, true);
  const cols = Object.keys(f);
  if (!cols.length) throw new HttpError(400, 'Nothing to change');
  const { rows } = await query(`UPDATE mail_accounts SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(',')} WHERE id = $1 RETURNING *`, [id(req), ...Object.values(f)]);
  res.json(publicAccount(rows[0]));
}));

mailApi.post('/accounts/:id/test', requireAdmin, wrap(async (req, res) => {
  const a = await getAccount(id(req));
  try {
    await verifyAccount(a);
    await query('UPDATE mail_accounts SET last_error = NULL WHERE id = $1', [a.id]);
    res.json({ ok: true });
  } catch (e) {
    const { message } = classifyError(e);
    await query('UPDATE mail_accounts SET last_error = $2 WHERE id = $1', [a.id, message]);
    throw new HttpError(400, message);
  }
}));

mailApi.post('/accounts/:id/aliases', requireAdmin, wrap(async (req, res) => {
  const a = await getAccount(id(req));
  if (a.provider !== 'google' || !a.refresh_token_enc) throw new HttpError(400, 'Only connected Google mailboxes have aliases');
  const aliases = await listAliases(a.refresh_token_enc).catch((e) => { throw new HttpError(400, e.message); });
  const { rows } = await query('UPDATE mail_accounts SET aliases = $2 WHERE id = $1 RETURNING *', [a.id, JSON.stringify(aliases)]);
  res.json(publicAccount(rows[0]));
}));

mailApi.delete('/accounts/:id', requireAdmin, wrap(async (req, res) => {
  const a = await getAccount(id(req));
  const { rows: [u] } = await query(`SELECT count(*)::int n FROM campaigns WHERE account_id = $1 AND status = 'running'`, [a.id]);
  if (u.n) throw new HttpError(409, 'This mailbox has a running campaign. Pause or cancel it first.');
  const { rows: [used] } = await query('SELECT count(*)::int n FROM campaigns WHERE account_id = $1', [a.id]);
  if (used.n) {
    // Campaign history references the mailbox, so keep the row but switch it off and wipe its credentials.
    await query(`UPDATE mail_accounts SET is_active = false, password_enc = '', refresh_token_enc = NULL, label = label || ' (removed)' WHERE id = $1`, [a.id]);
  } else {
    await query('DELETE FROM mail_accounts WHERE id = $1', [a.id]);
  }
  if (a.refresh_token_enc) await revokeToken(decrypt(a.refresh_token_enc));
  res.json({ ok: true });
}));

// ---------- Google connect ----------
const oauthStates = new Map();
mailApi.get('/google/connect', requireAdmin, wrap(async (req, res) => {
  if (!googleConfigured()) throw new HttpError(500, 'Google sign-in is not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to server/.env.');
  const state = randomBytes(24).toString('hex');
  oauthStates.set(state, Date.now() + 10 * 60 * 1000);
  for (const [k, exp] of oauthStates) if (exp < Date.now()) oauthStates.delete(k);
  const hint = str(req.query.email);
  res.redirect(authUrl(state, isEmail(hint) ? hint : undefined));
}));

mailApi.get('/google/callback', async (req, res) => {
  const back = (p) => res.redirect(`${appUrl()}/mailboxes?${new URLSearchParams(p)}`);
  try {
    if (!isAdmin(req)) return back({ google: 'error', msg: 'Only an admin can connect a Google mailbox. Sign in as admin and try again.' });
    const { state, code, error } = req.query;
    if (error) return back({ google: 'error', msg: error === 'access_denied' ? 'You cancelled the Google sign-in.' : 'Google reported a problem.' });
    if (!state || !(oauthStates.get(state) > Date.now())) return back({ google: 'error', msg: 'The sign-in session expired. Please try again.' });
    oauthStates.delete(state);
    if (!code) return back({ google: 'error', msg: 'Google did not return a sign-in code.' });
    const tokens = await exchangeCode(code);
    const granted = (tokens.scope || '').split(' ');
    if (!granted.includes(GMAIL_SEND_SCOPE)) return back({ google: 'error', msg: 'Permission to send email was not granted. Tick it and try again.' });
    if (!granted.includes(GMAIL_SETTINGS_SCOPE)) return back({ google: 'error', msg: "Permission to see the mailbox's send-as addresses was not granted. Tick it and try again." });
    if (!tokens.refresh_token) return back({ google: 'error', msg: 'Google did not return long-term access. Remove the app at myaccount.google.com/permissions and try again.' });
    const email = await userEmail(tokens.access_token);
    const enc = encrypt(tokens.refresh_token);
    const aliases = await listAliases(enc);
    const { rows: [ex] } = await query('SELECT id FROM mail_accounts WHERE google_email = $1', [email]);
    if (ex) {
      await query(`UPDATE mail_accounts SET refresh_token_enc = $2, aliases = $3, is_active = true, last_error = NULL WHERE id = $1`, [ex.id, enc, JSON.stringify(aliases)]);
    } else {
      await query(
        `INSERT INTO mail_accounts (provider, label, host, port, secure, username, refresh_token_enc, google_email, from_email, aliases)
         VALUES ('google', $1, 'gmail-api', 443, true, $2, $3, $2, $2, $4)`, [`Gmail (${email})`, email, enc, JSON.stringify(aliases)]);
    }
    back({ google: 'connected', email });
  } catch (e) {
    console.error('[google callback]', e);
    back({ google: 'error', msg: e.message || 'Could not connect Google.' });
  }
});

// ---------- templates ----------
// Everyone can use every template; only its author or an admin can change it.
async function ownTemplate(req) {
  const { rows: [t] } = await query('SELECT created_by FROM mail_templates WHERE id = $1', [id(req)]);
  if (!t) throw new HttpError(404, 'Template not found');
  if (!isAdmin(req) && t.created_by !== req.user.id) throw new HttpError(403, 'Only the author of this template or an admin can change it');
}
mailApi.get('/templates', wrap(async (req, res) => {
  res.json((await query(`SELECT t.*, u.name AS author FROM mail_templates t LEFT JOIN users u ON u.id = t.created_by ORDER BY t.updated_at DESC`)).rows
    .map((t) => ({ ...t, can_edit: isAdmin(req) || t.created_by === req.user.id })));
}));

const templateBody = (b) => {
  const name = str(b.name), subject = str(b.subject), body = String(b.bodyHtml ?? '');
  if (!name || !subject || !body.replace(/<[^>]*>/g, '').trim()) throw new HttpError(400, 'Name, subject and message are required');
  return [name, subject, body];
};
mailApi.post('/templates', wrap(async (req, res) => {
  const { rows } = await query('INSERT INTO mail_templates (name, subject, body_html, created_by) VALUES ($1,$2,$3,$4) RETURNING *', [...templateBody(req.body || {}), req.user.id]);
  res.status(201).json(rows[0]);
}));
mailApi.put('/templates/:id', wrap(async (req, res) => {
  await ownTemplate(req);
  const { rows } = await query('UPDATE mail_templates SET name=$2, subject=$3, body_html=$4, updated_at=now() WHERE id=$1 RETURNING *', [id(req), ...templateBody(req.body || {})]);
  res.json(rows[0]);
}));
mailApi.delete('/templates/:id', wrap(async (req, res) => {
  await ownTemplate(req);
  await query('DELETE FROM mail_templates WHERE id = $1', [id(req)]);
  res.json({ ok: true });
}));

// ---------- attachments (uploaded first, linked to a campaign when it is created) ----------
const attachmentInfo = 'id, filename, content_type, size';
mailApi.post('/attachments', upload.single('file'), wrap(async (req, res) => {
  const f = req.file;
  if (!f) throw new HttpError(400, 'Choose a file');
  const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
  if (BLOCKED.test(name)) throw new HttpError(400, `"${name}" cannot be sent: mail providers block this file type. Zip it or use a link instead.`);
  if (!f.size) throw new HttpError(400, `"${name}" is empty`);
  const { rows } = await query(`INSERT INTO mail_attachments (filename, content_type, size, data, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING ${attachmentInfo}`, [name, f.mimetype || 'application/octet-stream', f.size, f.buffer, req.user.id]);
  res.status(201).json(rows[0]);
}));
mailApi.delete('/attachments/:id', wrap(async (req, res) => {
  await query('DELETE FROM mail_attachments WHERE id = $1 AND campaign_id IS NULL AND created_by = $2', [id(req), req.user.id]);
  res.json({ ok: true });
}));

async function loadStaged(ids = [], userId, withData = false) {
  if (!ids.length) return [];
  if (ids.length > MAX_FILES) throw new HttpError(400, `At most ${MAX_FILES} attachments per email`);
  const { rows } = await query(`SELECT ${attachmentInfo}${withData ? ', data' : ''} FROM mail_attachments WHERE id = ANY($1) AND campaign_id IS NULL AND created_by = $2`, [ids.map(Number), userId]);
  if (rows.length !== new Set(ids.map(Number)).size) throw new HttpError(400, 'An attachment is no longer available. Add the file again.');
  const total = rows.reduce((n, r) => n + r.size, 0);
  if (total > MAX_FILE) throw new HttpError(413, `Attachments total ${(total / 1048576).toFixed(1)} MB; the limit is ${MAX_FILE / 1048576} MB per email`);
  return rows;
}

// ---------- recipients ----------
const SENDABLE = `x.email IS NOT NULL AND x.email <> '' AND x.contact_status = 'active' AND x.mail_status NOT IN ('queued','scheduled')`;

function recipientQuery(b) {
  const params = [];
  let cond;
  if (Array.isArray(b.contactIds) && b.contactIds.length) {
    params.push(b.contactIds.map(Number));
    cond = [`x.id = ANY($1)`];
  } else if (b.filter) {
    cond = contactWhere(b.filter, params).where;
  } else {
    throw new HttpError(400, 'Select at least one contact');
  }
  return { sql: `FROM contacts x JOIN companies c ON c.id = x.company_id WHERE ${[SENDABLE, ...cond].join(' AND ')}`, params };
}

// How many of the selection can actually be emailed (the rest have no email, are bounced / unsubscribed, or are already queued).
mailApi.post('/recipients', wrap(async (req, res) => {
  const b = req.body || {};
  const { sql, params } = recipientQuery(b);
  const { rows: [r] } = await query(`SELECT count(DISTINCT lower(x.email))::int AS sendable ${sql}`, params);
  let selected;
  if (Array.isArray(b.contactIds) && b.contactIds.length) selected = b.contactIds.length;
  else {
    const p2 = [];
    const cond = contactWhere(b.filter, p2).where;
    selected = (await query(`SELECT count(*)::int n FROM contacts x JOIN companies c ON c.id = x.company_id ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}`, p2)).rows[0].n;
  }
  res.json({ sendable: r.sendable, selected });
}));

// Renders a template for one real contact (or sample values) so people see exactly what will go out.
async function sampleVars(contactId) {
  const { rows: [r] } = await query(
    `SELECT x.id AS cid, x.name, x.email, x.phone, x.title, x.role, c.name AS company, c.website, jc.n AS job_count,
            lj.title AS job_title, lj.url AS job_url, lj.location AS job_location
     FROM contacts x JOIN companies c ON c.id = x.company_id
     LEFT JOIN LATERAL (SELECT count(*)::int AS n FROM jobs WHERE company_id = c.id) jc ON true
     LEFT JOIN LATERAL (SELECT title, url, location FROM jobs WHERE company_id = c.id ORDER BY COALESCE(posted_at, first_seen_at) DESC LIMIT 1) lj ON true
     WHERE ($1::int IS NULL OR x.id = $1) ORDER BY (x.name IS NOT NULL) DESC, (lj.title IS NOT NULL) DESC, x.id LIMIT 1`, [contactId || null]);
  if (!r) {
    return contactVars({ name: 'Priya Sharma', email: 'priya@example.com', title: 'Talent Acquisition Lead', role: 'recruiter', company: 'Acme Pvt Ltd', job_title: 'Senior Sales Executive', job_url: 'https://example.com/job', job_location: 'Bengaluru', job_count: 3, unsubscribe_url: `${appUrl()}/api/mail/unsubscribe?t=preview` });
  }
  return contactVars({ ...r, unsubscribe_url: `${appUrl()}/api/mail/unsubscribe?t=${unsubToken(r.cid)}` });
}

mailApi.post('/preview', wrap(async (req, res) => {
  const { subject = '', bodyHtml = '', contactId } = req.body || {};
  const vars = await sampleVars(contactId);
  res.json({ subject: render(subject, vars), html: composeHtml(bodyHtml, vars), to: vars.email });
}));

// ---------- campaigns ----------
async function pickAccount(accountId) {
  const { rows } = accountId
    ? await query('SELECT * FROM mail_accounts WHERE id = $1', [Number(accountId)])
    : await query('SELECT * FROM mail_accounts WHERE is_active ORDER BY id LIMIT 1');
  const a = rows[0];
  if (!a) throw new HttpError(400, 'Add a mailbox first (Mailboxes page).');
  if (!a.is_active) throw new HttpError(400, 'That mailbox is switched off.');
  if (a.provider === 'google' && !a.refresh_token_enc) throw new HttpError(400, 'That Gmail mailbox is disconnected. Reconnect it.');
  return a;
}

// Who may send from where: a salesperson always uses the mailbox + address an admin assigned to them;
// an admin may pick any mailbox (defaulting to their own assignment).
async function resolveSender(user, accountId, fromEmail) {
  if (user.role !== 'admin') {
    if (!user.sender_account_id) throw new HttpError(400, 'No sender mailbox is assigned to you yet. Ask an admin to assign one.');
    accountId = user.sender_account_id;
    fromEmail = user.sender_email;
  } else if (!accountId && user.sender_account_id) {
    accountId = user.sender_account_id;
    fromEmail = fromEmail || user.sender_email;
  }
  const acc = await pickAccount(accountId);
  return { acc, from: await pickFrom(acc, fromEmail) };
}

// Gmail only honours From addresses that are verified "Send mail as" aliases of the mailbox.
async function pickFrom(acc, wanted) {
  const w = str(wanted).toLowerCase();
  if (acc.provider !== 'google') return acc.from_email;
  const aliases = Array.isArray(acc.aliases) ? acc.aliases : [];
  if (!w) return acc.google_email;
  const al = aliases.find((x) => x.email === w);
  if (!al || !al.verified) throw new HttpError(400, `${w} is not a verified "Send mail as" address of ${acc.google_email}.`);
  return w;
}

mailApi.post('/send-test', wrap(async (req, res) => {
  const b = req.body || {};
  const to = str(b.to).toLowerCase();
  if (!isEmail(to)) throw new HttpError(400, 'Enter a valid email address to send the test to');
  const { acc, from } = await resolveSender(req.user, b.accountId, b.fromEmail);
  const vars = await sampleVars(b.contactId);
  const html = composeHtml(String(b.bodyHtml || ''), vars);
  const files = (await loadStaged((b.attachmentIds || []).map(Number), req.user.id, true)).map((f) => ({ filename: f.filename, contentType: f.content_type, content: f.data }));
  try {
    await sendMail(acc, { to, subject: `[TEST] ${render(String(b.subject || ''), vars)}`, html, text: htmlToText(html), attachments: files }, { fromEmail: from, fromName: acc.from_name });
  } catch (e) { throw new HttpError(400, classifyError(e).message); }
  res.json({ ok: true });
}));

const withCounts = async (campaigns) => {
  const { rows: groups } = await query('SELECT campaign_id, status, count(*)::int n FROM email_jobs WHERE campaign_id = ANY($1) GROUP BY 1,2', [campaigns.map((c) => c.id)]);
  return campaigns.map((c) => {
    const counts = { pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0 };
    groups.filter((g) => g.campaign_id === c.id).forEach((g) => (counts[g.status] = g.n));
    return { ...c, counts };
  });
};

// Salespeople see their own campaigns; admins see everyone's.
const ownCampaign = (req, c) => {
  if (!isAdmin(req) && c.created_by !== req.user.id) throw new HttpError(404, 'Campaign not found');
};
mailApi.get('/campaigns', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT c.*, a.label AS account_label, u.name AS created_by_name FROM campaigns c JOIN mail_accounts a ON a.id = c.account_id
     LEFT JOIN users u ON u.id = c.created_by WHERE ($1::int IS NULL OR c.created_by = $1) ORDER BY c.created_at DESC LIMIT 200`, [isAdmin(req) ? null : req.user.id]);
  res.json(await withCounts(rows));
}));

mailApi.post('/campaigns', wrap(async (req, res) => {
  const b = req.body || {};
  const scheduledAt = b.scheduledAt ? new Date(b.scheduledAt) : null;
  if (scheduledAt && (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() + 60_000)) throw new HttpError(400, 'Pick a time at least 2 minutes from now');
  if (scheduledAt && scheduledAt.getTime() > Date.now() + 366 * 24 * HOUR) throw new HttpError(400, 'Schedule at most one year ahead');

  const { acc, from: fromEmail } = await resolveSender(req.user, b.accountId, b.fromEmail);
  const files = await loadStaged((b.attachmentIds || []).map(Number), req.user.id);

  let subject = str(b.subject), bodyHtml = b.bodyHtml;
  if (b.templateId) {
    const { rows: [t] } = await query('SELECT * FROM mail_templates WHERE id = $1', [Number(b.templateId)]);
    if (!t) throw new HttpError(400, 'Template not found');
    subject = t.subject; bodyHtml = t.body_html;
  }
  if (!subject || !bodyHtml) throw new HttpError(400, 'Choose a template');

  const { sql, params } = recipientQuery(b);
  const { rows: contacts } = await query(`SELECT DISTINCT ON (lower(x.email)) x.id, x.email ${sql} ORDER BY lower(x.email), x.id`, params);
  if (!contacts.length) throw new HttpError(400, 'Nothing to send: the selection has no email addresses, is already queued, or the contacts are bounced / unsubscribed.');

  const client = await pool.connect();
  let campaignId;
  try {
    await client.query('BEGIN');
    const start = b.start !== false;
    const { rows: [c] } = await client.query(
      `INSERT INTO campaigns (name, status, template_id, account_id, subject, body_html, from_email, from_name, scheduled_at, started_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [str(b.name) || `Mail ${new Date().toLocaleString('en-IN')}`, start ? 'running' : 'draft', b.templateId ? Number(b.templateId) : null, acc.id, subject, bodyHtml,
        fromEmail, acc.from_name, scheduledAt, start ? scheduledAt || new Date() : null, req.user.id]);
    campaignId = c.id;
    if (files.length) await client.query('UPDATE mail_attachments SET campaign_id = $1 WHERE id = ANY($2) AND campaign_id IS NULL', [campaignId, files.map((f) => f.id)]);
    for (let i = 0; i < contacts.length; i += 2000) {
      const chunk = contacts.slice(i, i + 2000);
      await client.query(
        `INSERT INTO email_jobs (campaign_id, contact_id, to_email, run_after)
         SELECT $1, t.cid, t.email, COALESCE($4::timestamptz, now()) FROM unnest($2::int[], $3::text[]) AS t(cid, email) ON CONFLICT DO NOTHING`,
        [campaignId, chunk.map((r) => r.id), chunk.map((r) => r.email), scheduledAt]);
    }
    await client.query('UPDATE contacts SET mail_status = $2, last_mail_error = NULL WHERE id = ANY($1)', [contacts.map((r) => r.id), scheduledAt ? 'scheduled' : 'queued']);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  wakeWorker();
  res.status(201).json({ id: campaignId, recipients: contacts.length });
}));

mailApi.get('/campaigns/:id', wrap(async (req, res) => {
  const cid = id(req);
  const { rows: [c] } = await query(
    `SELECT c.*, a.label AS account_label, a.daily_limit, a.hourly_limit, a.next_send_at, a.last_error
     FROM campaigns c JOIN mail_accounts a ON a.id = c.account_id WHERE c.id = $1`, [cid]);
  if (!c) throw new HttpError(404, 'Campaign not found');
  ownCampaign(req, c);
  const page = Math.max(1, Number(req.query.page) || 1), pageSize = 25;
  const status = str(req.query.status);
  const params = status ? [cid, status] : [cid];
  const cond = `j.campaign_id = $1${status ? ' AND j.status = $2' : ''}`;
  const [totalRes, jobsRes, counted, sent, files] = await Promise.all([
    query(`SELECT count(*)::int n FROM email_jobs j WHERE ${cond}`, params),
    query(
      `SELECT j.id, j.to_email, j.status, j.attempts, j.error, j.sent_at, x.name, co.name AS company
       FROM email_jobs j JOIN contacts x ON x.id = j.contact_id JOIN companies co ON co.id = x.company_id
       WHERE ${cond} ORDER BY j.sent_at DESC NULLS LAST, j.id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params),
    withCounts([c]),
    sentCounts(c.account_id),
    query(`SELECT ${attachmentInfo} FROM mail_attachments WHERE campaign_id = $1 ORDER BY id`, [cid]),
  ]);
  res.json({ campaign: counted[0], jobs: jobsRes.rows, total: totalRes.rows[0].n, page, pageSize, accountSent: sent, attachments: files.rows });
}));

mailApi.post('/campaigns/:id/action', wrap(async (req, res) => {
  const cid = id(req);
  const { action, scheduledAt } = req.body || {};
  const { rows: [c] } = await query('SELECT * FROM campaigns WHERE id = $1', [cid]);
  if (!c) throw new HttpError(404, 'Campaign not found');
  ownCampaign(req, c);
  const pendingContacts = `SELECT contact_id FROM email_jobs WHERE campaign_id = $1 AND status = 'pending'`;

  if (action === 'reschedule' || action === 'sendNow') {
    const { rows: [s] } = await query(`SELECT count(*)::int n FROM email_jobs WHERE campaign_id = $1 AND status IN ('sent','failed','sending')`, [cid]);
    if (!c.scheduled_at || s.n || !['running', 'paused'].includes(c.status)) throw new HttpError(409, 'This batch is already sending or finished');
    const at = action === 'sendNow' ? null : scheduledAt ? new Date(scheduledAt) : null;
    if (action === 'reschedule') {
      if (!at || Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) throw new HttpError(400, 'Pick a time at least 2 minutes from now');
      if (at.getTime() > Date.now() + 366 * 24 * HOUR) throw new HttpError(400, 'Schedule at most one year ahead');
    }
    await query(`UPDATE email_jobs SET run_after = COALESCE($2::timestamptz, now()), attempts = 0, error = NULL WHERE campaign_id = $1 AND status = 'pending'`, [cid, at]);
    await query(`UPDATE contacts SET mail_status = $2 WHERE mail_status IN ('scheduled','queued') AND id IN (SELECT contact_id FROM email_jobs WHERE campaign_id = $1 AND status = 'pending')`, [cid, at ? 'scheduled' : 'queued']);
    await query(`UPDATE campaigns SET scheduled_at = $2, status = 'running', status_note = NULL WHERE id = $1`, [cid, at]);
  } else if (action === 'start' || action === 'resume') {
    if (!['draft', 'paused'].includes(c.status)) throw new HttpError(409, `Cannot ${action} a ${c.status} campaign`);
    const late = c.scheduled_at && new Date(c.scheduled_at).getTime() < Date.now();
    await query(`UPDATE campaigns SET status = 'running', status_note = NULL, started_at = COALESCE(started_at, now())${late ? ', scheduled_at = NULL' : ''} WHERE id = $1`, [cid]);
  } else if (action === 'pause') {
    if (c.status !== 'running') throw new HttpError(409, 'Only a running campaign can be paused');
    await query(`UPDATE campaigns SET status = 'paused', status_note = NULL WHERE id = $1`, [cid]);
  } else if (action === 'cancel') {
    if (['completed', 'cancelled'].includes(c.status)) throw new HttpError(409, 'Campaign already finished');
    await query(`UPDATE contacts SET mail_status = 'not_sent' WHERE mail_status IN ('scheduled','queued') AND id IN (${pendingContacts})`, [cid]);
    await query(`UPDATE email_jobs SET status = 'skipped', error = 'Campaign cancelled' WHERE campaign_id = $1 AND status = 'pending'`, [cid]);
    await query(`UPDATE campaigns SET status = 'cancelled', finished_at = now(), status_note = NULL WHERE id = $1`, [cid]);
  } else if (action === 'retryFailed') {
    await query(`UPDATE email_jobs SET status = 'pending', attempts = 0, error = NULL, run_after = now() WHERE campaign_id = $1 AND status = 'failed'`, [cid]);
    await query(`UPDATE campaigns SET status = 'running', finished_at = NULL, status_note = NULL WHERE id = $1`, [cid]);
  } else {
    throw new HttpError(400, 'Unknown action');
  }
  wakeWorker();
  res.json({ ok: true });
}));

mailApi.delete('/campaigns/:id', wrap(async (req, res) => {
  const { rows: [c] } = await query('SELECT status, created_by FROM campaigns WHERE id = $1', [id(req)]);
  if (!c) throw new HttpError(404, 'Campaign not found');
  ownCampaign(req, c);
  if (c.status === 'running') throw new HttpError(409, 'Pause or cancel the campaign before deleting it');
  await query('DELETE FROM campaigns WHERE id = $1', [id(req)]);
  res.json({ ok: true });
}));

// ---------- unsubscribe (public link inside every email) ----------
mailApi.get('/unsubscribe', async (req, res) => {
  const page = (msg) => res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title><body style="font-family:system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px;color:#161a2b"><h2>${msg}</h2></body>`);
  try {
    const cid = readUnsubToken(req.query.t);
    if (!cid) return page('This unsubscribe link is not valid.');
    // Everyone sharing the address stops receiving mail, not just the one row.
    await query(`UPDATE contacts SET contact_status = 'do_not_contact' WHERE email IS NOT NULL AND lower(email) = (SELECT lower(email) FROM contacts WHERE id = $1)`, [cid]);
    await query(`UPDATE contacts SET contact_status = 'do_not_contact' WHERE id = $1`, [cid]);
    page("You've been unsubscribed. You won't receive any more emails from us.");
  } catch { page('Something went wrong. Please try again.'); }
});
