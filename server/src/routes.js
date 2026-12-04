import { Router } from 'express';
import cron from 'node-cron';
import { query } from './db.js';
import { getSettings, publicSettings, saveSettings } from './services/settings.js';
import { runScrape, getCurrent } from './services/runner.js';
import { startScheduler } from './scheduler.js';
import { BUILTIN } from './scrapers/index.js';
import multer from 'multer';
import { parseFile, importRows } from './services/importer.js';
import { findContacts } from './services/contacts.js';
import { buildWorkbook, buildCombinedWorkbook } from './services/exporter.js';
import { mailApi } from './mail/routes.js';
import { candidatesApi } from './candidates/routes.js';
import { jobSearchApi } from './search/routes.js';
import { leadsApi } from './leads/routes.js';
import { providersApi, callbacksApi } from './providers/routes.js';
import { attachUser, authApi, requireUser, requireAdmin, usersApi } from './auth.js';
import { contactWhere } from './mail/filters.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

export const api = Router();
// Everything except sign-in, first-run setup and the unsubscribe link needs a signed-in user.
api.use('/auth', authApi);
api.use('/provider-callbacks', callbacksApi);
api.use(attachUser);
api.use((req, res, next) => (req.path === '/mail/unsubscribe' ? next() : requireUser(req, res, next)));
api.use('/users', usersApi);
api.use('/mail', mailApi);
api.use('/candidates', candidatesApi);
api.use('/job-search', jobSearchApi);
api.use('/leads', leadsApi);
api.use('/providers', providersApi);
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => res.status(500).json({ error: e.message }));

const RANGE_HOURS = { '24h': 24, '3d': 72, '7d': 168, '30d': 720 };
const SORTS = {
  posted: 'COALESCE(j.posted_at, j.first_seen_at)',
  title: 'j.title',
  company: 'j.company_name',
  source: 'j.source',
  location: 'j.location',
  lead: 'j.lead_score',
};

api.get('/jobs', wrap(async (req, res) => {
  const { q, source, range = '24h', location, company, lead, page = 1, pageSize = 25, sort = 'posted', dir = 'desc' } = req.query;
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (RANGE_HOURS[range]) add(`COALESCE(j.posted_at, j.first_seen_at) >= now() - (? || ' hours')::interval`, String(RANGE_HOURS[range]));
  if (q) {
    params.push(`%${q}%`);
    const n = `$${params.length}`;
    where.push(`(j.title ILIKE ${n} OR j.company_name ILIKE ${n} OR j.description ILIKE ${n})`);
  }
  if (source === 'upload') where.push(`j.source LIKE 'upload%'`);
  else if (source) add(`j.source = ?`, source);
  if (location) add(`j.location ILIKE ?`, `%${location}%`);
  if (company) add(`j.company_id = ?`, Number(company));
  if (['hot', 'warm', 'nurture', 'cold'].includes(lead)) add(`j.lead_status = ?`, lead);
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const limit = Math.min(Number(pageSize) || 25, 100);
  const offset = (Math.max(Number(page), 1) - 1) * limit;
  const order = `${SORTS[sort] || SORTS.posted} ${dir === 'asc' ? 'ASC' : 'DESC'} NULLS LAST`;

  const total = (await query(`SELECT count(*)::int AS n FROM jobs j ${w}`, params)).rows[0].n;
  const { rows } = await query(
    `SELECT j.id, j.source, j.url, j.title, j.company_id, j.company_name, j.location, j.job_type, j.experience, j.salary,
            j.tags, COALESCE(j.posted_at, j.first_seen_at) AS posted_at, (j.posted_at IS NULL) AS posted_estimated,
            j.poster_name, j.poster_title, j.lead_status, j.lead_score, j.lead_reason, j.lead_method, c.logo_url, c.website,
            (SELECT COALESCE(x.name, x.email) FROM contacts x WHERE x.company_id = j.company_id AND x.role IN ('recruiter','hr')
               ORDER BY (x.name IS NOT NULL) DESC, x.id LIMIT 1) AS hr_name,
            (SELECT COALESCE(x.title, x.role) FROM contacts x WHERE x.company_id = j.company_id AND x.role IN ('recruiter','hr')
               ORDER BY (x.name IS NOT NULL) DESC, x.id LIMIT 1) AS hr_title
     FROM jobs j LEFT JOIN companies c ON c.id = j.company_id ${w}
     ORDER BY ${order}, j.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  res.json({ rows, total, page: Number(page), pageSize: limit });
}));

api.get('/jobs/:id', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT j.*, COALESCE(j.posted_at, j.first_seen_at) AS posted_at_effective, to_jsonb(c) AS company
     FROM jobs j LEFT JOIN companies c ON c.id = j.company_id WHERE j.id = $1`,
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  const other = await query(
    `SELECT id, title, source, location, COALESCE(posted_at, first_seen_at) AS posted_at FROM jobs
     WHERE company_id = $1 AND id <> $2 ORDER BY 4 DESC LIMIT 8`,
    [rows[0].company_id, rows[0].id]
  );
  const contacts = await query(
    `SELECT * FROM contacts WHERE company_id = $1
     ORDER BY (job_id = $2) DESC NULLS LAST, CASE role WHEN 'recruiter' THEN 0 WHEN 'hr' THEN 1 WHEN 'decision_maker' THEN 2 ELSE 3 END, id LIMIT 15`,
    [rows[0].company_id, rows[0].id]
  );
  res.json({ ...rows[0], other_jobs: other.rows, contacts: contacts.rows });
}));

api.get('/stats', wrap(async (_req, res) => {
  const s = (await query(
    `SELECT
       count(*) FILTER (WHERE COALESCE(posted_at, first_seen_at) >= now() - interval '24 hours')::int AS last24h,
       count(*) FILTER (WHERE COALESCE(posted_at, first_seen_at) >= now() - interval '7 days')::int AS last7d,
       count(*)::int AS total,
       count(DISTINCT company_id) FILTER (WHERE COALESCE(posted_at, first_seen_at) >= now() - interval '24 hours')::int AS companies24h
     FROM jobs`)).rows[0];
  const bySource = (await query(
    `SELECT source, count(*)::int AS n FROM jobs
     WHERE COALESCE(posted_at, first_seen_at) >= now() - interval '24 hours' GROUP BY source ORDER BY n DESC`)).rows;
  const lastRun = (await query(`SELECT * FROM scrape_runs ORDER BY id DESC LIMIT 1`)).rows[0] || null;
  const settings = await getSettings();
  res.json({ ...s, bySource, lastRun, running: getCurrent(), schedule: settings.scheduleEnabled ? settings.schedule : null });
}));

api.get('/companies', wrap(async (req, res) => {
  const { q, page = 1, pageSize = 25 } = req.query;
  const limit = Math.min(Number(pageSize) || 25, 100);
  const params = [];
  let w = '';
  if (q) { params.push(`%${q}%`); w = 'WHERE c.name ILIKE $1 OR c.industry ILIKE $1'; }
  const total = (await query(`SELECT count(*)::int n FROM companies c ${w}`, params)).rows[0].n;
  const { rows } = await query(
    `SELECT c.*, count(j.id)::int AS job_count, max(COALESCE(j.posted_at, j.first_seen_at)) AS latest_job
     FROM companies c LEFT JOIN jobs j ON j.company_id = c.id ${w}
     GROUP BY c.id ORDER BY latest_job DESC NULLS LAST LIMIT ${limit} OFFSET ${(Math.max(Number(page), 1) - 1) * limit}`,
    params
  );
  res.json({ rows, total });
}));

api.get('/companies/:id', wrap(async (req, res) => {
  const c = (await query('SELECT * FROM companies WHERE id = $1', [req.params.id])).rows[0];
  if (!c) return res.status(404).json({ error: 'Not found' });
  const jobs = (await query(
    `SELECT id, title, source, url, location, COALESCE(posted_at, first_seen_at) AS posted_at, poster_name, poster_title
     FROM jobs WHERE company_id = $1 ORDER BY 6 DESC LIMIT 50`, [c.id])).rows;
  const contacts = (await query(
    `SELECT * FROM contacts WHERE company_id = $1
     ORDER BY CASE role WHEN 'recruiter' THEN 0 WHEN 'hr' THEN 1 WHEN 'decision_maker' THEN 2 ELSE 3 END, id`, [c.id])).rows;
  res.json({ ...c, jobs, contacts });
}));

api.post('/companies/:id/find-contacts', wrap(async (req, res) => {
  res.json(await findContacts(Number(req.params.id), { paid: !!req.body?.paid, jobId: Number(req.body?.jobId) || null, userId: req.user?.id }));
}));

api.patch('/companies/:id', wrap(async (req, res) => {
  const website = String(req.body?.website || '').trim();
  if (!/^(https?:\/\/)?[\w-]+(\.[\w-]+)+/i.test(website)) return res.status(400).json({ error: 'Enter a valid website' });
  await query('UPDATE companies SET website = $2, enriched_at = NULL WHERE id = $1', [req.params.id, website]);
  res.json({ ok: true });
}));

api.get('/contacts', wrap(async (req, res) => {
  const { page = 1, pageSize = 25 } = req.query;
  const { where, params } = contactWhere(req.query);
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const limit = Math.min(Number(pageSize) || 25, 100);
  const total = (await query(`SELECT count(*)::int n FROM contacts x JOIN companies c ON c.id = x.company_id ${w}`, params)).rows[0].n;
  const { rows } = await query(
    `SELECT x.*, c.name AS company_name, c.logo_url FROM contacts x JOIN companies c ON c.id = x.company_id ${w}
     ORDER BY x.id DESC LIMIT ${limit} OFFSET ${(Math.max(Number(page), 1) - 1) * limit}`, params);
  res.json({ rows, total });
}));

api.post('/import', upload.single('file'), wrap(async (req, res) => {
  const type = req.body?.type === 'contacts' ? 'contacts' : 'jobs';
  if (!req.file) return res.status(400).json({ error: 'Choose a file to upload' });
  let rows;
  try { rows = await parseFile(req.file); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (!rows.length) return res.status(400).json({ error: 'The file has no data rows' });
  res.json(await importRows(rows, type));
}));

api.get('/export.xlsx', wrap(async (_req, res) => {
  const wb = _req.query.format === 'multi' ? await buildWorkbook() : await buildCombinedWorkbook();
  const stamp = new Date().toISOString().slice(0, 10);
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="jobradar-export-${stamp}.xlsx"`,
  });
  await wb.xlsx.write(res);
  res.end();
}));

api.get('/import/template/:type', (req, res) => {
  const jobs = 'title,company,location,url,posted,source,salary,experience,job type,description,skills,website,recruiter name,recruiter title,recruiter email,recruiter phone,recruiter profile\n';
  const contacts = 'company,name,title,email,phone,profile url,website\n';
  res.set({ 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="${req.params.type}-template.csv"` });
  res.send(req.params.type === 'contacts' ? contacts : jobs);
});

api.get('/runs', wrap(async (_req, res) => {
  res.json((await query('SELECT * FROM scrape_runs ORDER BY id DESC LIMIT 30')).rows);
}));

api.post('/runs', requireAdmin, wrap(async (_req, res) => {
  if (getCurrent()) return res.status(409).json({ error: 'A scrape run is already in progress' });
  runScrape('manual').catch((e) => console.error('[manual run] failed:', e.message));
  res.status(202).json({ started: true });
}));

api.get('/settings', requireAdmin, wrap(async (_req, res) => {
  res.json({ ...publicSettings(await getSettings()), availableSources: BUILTIN.map((s) => ({ id: s.id, name: s.name })) });
}));

api.put('/settings', requireAdmin, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.schedule && !cron.validate(b.schedule)) return res.status(400).json({ error: 'Invalid cron expression' });
  const saved = await saveSettings(b);
  await startScheduler();
  res.json(publicSettings(saved));
}));

api.get('/sources', requireAdmin, wrap(async (_req, res) => {
  res.json((await query('SELECT * FROM custom_sources ORDER BY id DESC')).rows);
}));

api.post('/sources', requireAdmin, wrap(async (req, res) => {
  const { name, url, selectors } = req.body || {};
  try { new URL(url); } catch { return res.status(400).json({ error: 'A valid URL is required' }); }
  if (!name) return res.status(400).json({ error: 'Name is required' });
  const { rows } = await query(
    'INSERT INTO custom_sources(name, url, selectors) VALUES ($1,$2,$3) RETURNING *',
    [name, url, selectors ? JSON.stringify(selectors) : null]
  );
  res.status(201).json(rows[0]);
}));

api.patch('/sources/:id', requireAdmin, wrap(async (req, res) => {
  const { rows } = await query('UPDATE custom_sources SET enabled = $2 WHERE id = $1 RETURNING *', [req.params.id, !!req.body.enabled]);
  res.json(rows[0]);
}));

api.delete('/sources/:id', requireAdmin, wrap(async (req, res) => {
  await query('DELETE FROM custom_sources WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));
