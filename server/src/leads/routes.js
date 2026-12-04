import { Router } from 'express';
import { query } from '../db.js';
import { requireAdmin } from '../auth.js';
import { freeModels, LeadError, rescoreRules, scoreStale, scoreWithAi, setManual } from './scoring.js';

export const leadsApi = Router();
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => res.status(e.status || 500).json({ error: e.message }));

leadsApi.get('/summary', wrap(async (_req, res) => {
  const { rows } = await query(`SELECT COALESCE(lead_status, 'unscored') AS s, count(*)::int AS n FROM jobs
    WHERE COALESCE(posted_at, first_seen_at) >= now() - interval '30 days' GROUP BY 1`);
  res.json(Object.fromEntries(rows.map((r) => [r.s, r.n])));
}));

// Recompute the free rules score. body.ids optional (else everything stale).
leadsApi.post('/score', wrap(async (req, res) => {
  const ids = (req.body?.ids || []).map(Number).filter(Boolean);
  res.json({ scored: ids.length ? await rescoreRules(ids) : await scoreStale({ staleMinutes: 0 }) });
}));

// AI grading for specific jobs (max 60 per call, ~1s each on free models).
leadsApi.post('/ai', wrap(async (req, res) => {
  let ids = (req.body?.ids || []).map(Number).filter(Boolean);
  if (!ids.length && req.body?.top) {
    const { rows } = await query(`SELECT id FROM jobs WHERE COALESCE(posted_at, first_seen_at) >= now() - interval '7 days'
      AND COALESCE(lead_method,'rules') <> 'ai' ORDER BY lead_score DESC NULLS LAST LIMIT $1`, [Math.min(Number(req.body.top) || 20, 60)]);
    ids = rows.map((r) => r.id);
  }
  if (!ids.length) throw new LeadError('No jobs to score.');
  res.json(await scoreWithAi(ids));
}));

leadsApi.put('/job/:id', wrap(async (req, res) => { await setManual(Number(req.params.id), req.body?.status); res.json({ ok: true }); }));
leadsApi.get('/models', requireAdmin, wrap(async (_req, res) => res.json(await freeModels())));
