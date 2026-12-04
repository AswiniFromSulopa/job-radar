import { Router } from 'express';
import { query } from '../db.js';
import { requireAdmin } from '../auth.js';
import { buildQuery, DAILY_FREE_LIMIT, findCandidatesForJob, providerOf, SearchError, usageToday } from './finder.js';
import { getSettings } from '../services/settings.js';

export const candidatesApi = Router();
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => res.status(e.status || (e instanceof SearchError ? 400 : 500)).json({ error: e.message }));
const STATUSES = ['new', 'shortlisted', 'contacted', 'rejected'];

// Is search configured, and how much of today's free quota is used?
candidatesApi.get('/config', wrap(async (_req, res) => {
  const s = await getSettings();
  const provider = providerOf(s);
  // Google's free tier is 100/day; Serper is credit-based so there is no daily number to show.
  res.json({ configured: !!provider, provider, usedToday: await usageToday(), dailyFree: provider === 'google' ? DAILY_FREE_LIMIT : null });
}));

candidatesApi.get('/for-job/:jobId', wrap(async (req, res) => {
  const { rows: [job] } = await query('SELECT id, title, location, tags FROM jobs WHERE id = $1', [Number(req.params.jobId)]);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const { rows } = await query(
    `SELECT c.*, jc.score, jc.matched FROM job_candidates jc JOIN candidates c ON c.id = jc.candidate_id
     WHERE jc.job_id = $1 AND c.status <> 'rejected' ORDER BY jc.score DESC, c.id DESC`, [job.id]);
  res.json({ rows, query: buildQuery(job) });
}));

candidatesApi.post('/for-job/:jobId/find', wrap(async (req, res) => {
  const { rows: [job] } = await query('SELECT * FROM jobs WHERE id = $1', [Number(req.params.jobId)]);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(await findCandidatesForJob(job, { strict: req.body?.strict !== false, userId: req.user?.id }));
}));

candidatesApi.get('/', wrap(async (req, res) => {
  const { q, status, otw, page = 1, pageSize = 25 } = req.query;
  const where = [], params = [];
  if (status) { params.push(status); where.push(`c.status = $${params.length}`); }
  if (otw === '1') where.push(`c.open_to_work = 'signal'`);
  if (q) { params.push(`%${q}%`); const n = `$${params.length}`; where.push(`(c.name ILIKE ${n} OR c.headline ILIKE ${n} OR c.company ILIKE ${n} OR c.location ILIKE ${n})`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const limit = Math.min(Number(pageSize) || 25, 100);
  const total = (await query(`SELECT count(*)::int n FROM candidates c ${w}`, params)).rows[0].n;
  const { rows } = await query(
    `SELECT c.*, (SELECT count(*)::int FROM job_candidates jc WHERE jc.candidate_id = c.id) AS job_count,
            (SELECT j.title FROM job_candidates jc JOIN jobs j ON j.id = jc.job_id WHERE jc.candidate_id = c.id ORDER BY jc.score DESC LIMIT 1) AS best_job
     FROM candidates c ${w} ORDER BY c.found_at DESC LIMIT ${limit} OFFSET ${(Math.max(Number(page), 1) - 1) * limit}`, params);
  res.json({ rows, total });
}));

candidatesApi.patch('/:id', wrap(async (req, res) => {
  const b = req.body || {}, sets = [], vals = [Number(req.params.id)];
  if (b.status !== undefined) { if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'Invalid status' }); vals.push(b.status); sets.push(`status = $${vals.length}`); }
  if (b.notes !== undefined) { vals.push(String(b.notes).slice(0, 2000)); sets.push(`notes = $${vals.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to change' });
  const { rows } = await query(`UPDATE candidates SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
  rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'Candidate not found' });
}));

// Removing someone (e.g. they ask not to be listed) deletes them everywhere.
candidatesApi.delete('/:id', requireAdmin, wrap(async (req, res) => {
  await query('DELETE FROM candidates WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));
