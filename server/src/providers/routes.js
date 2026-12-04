import { Router } from 'express';
import { query } from '../db.js';
import { ProviderError, rocketreachFind } from './rocketreach.js';
import { handleCallback, revealRequest, status as shStatus, usedThisMonth } from './signalhire.js';
import { getSettings } from '../services/settings.js';

export const providersApi = Router();
export const callbacksApi = Router();
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => res.status(e.status || (e instanceof ProviderError ? 400 : 500)).json({ error: e.message }));

providersApi.get('/status', wrap(async (_req, res) => {
  const s = await getSettings();
  const rr = (await query(`SELECT COALESCE(sum(n),0)::int AS n FROM provider_usage WHERE provider='rocketreach' AND created_at >= date_trunc('month', now())`)).rows[0].n;
  res.json({ rocketreach: { configured: !!s.rocketreachApiKey, lookupsThisMonth: rr }, signalhire: await shStatus(), hunter: { configured: !!s.hunterApiKey } });
}));

providersApi.post('/rocketreach/company/:id', wrap(async (req, res) => {
  const { rows: [c] } = await query('SELECT * FROM companies WHERE id = $1', [Number(req.params.id)]);
  if (!c) return res.status(404).json({ error: 'Company not found' });
  res.json(await rocketreachFind(c, { jobId: req.body?.jobId || null, userId: req.user?.id }));
}));

providersApi.post('/signalhire/reveal', wrap(async (req, res) => {
  res.json(await revealRequest({ contactId: Number(req.body?.contactId) || null, jobId: Number(req.body?.jobId) || null }, req.user?.id));
}));

providersApi.get('/requests/:id', wrap(async (req, res) => {
  const { rows: [r] } = await query(`SELECT r.id, r.status, r.note, c.email, c.phone FROM provider_requests r LEFT JOIN contacts c ON c.id = r.contact_id WHERE r.id = $1`, [Number(req.params.id)]);
  if (!r) return res.status(404).json({ error: 'Not found' });
  res.json(r);
}));

// Public (no login): SignalHire posts here.
callbacksApi.post('/signalhire/:token', (req, res) => {
  handleCallback(req.params.token, req.body).then((ok) => res.sendStatus(ok ? 200 : 404)).catch(() => res.sendStatus(500));
});
void usedThisMonth;
