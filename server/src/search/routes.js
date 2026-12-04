import { Router } from 'express';
import { SearchError } from '../candidates/finder.js';
import { buildJobQuery, searchJobs } from './jobsearch.js';

export const jobSearchApi = Router();
let busy = false;

jobSearchApi.post('/', async (req, res) => {
  if (busy) return res.status(429).json({ error: 'Another job search is running. Wait for it to finish.' });
  busy = true;
  try { res.json(await searchJobs(req.body || {})); }
  catch (e) { res.status(e.status || (e instanceof SearchError ? 400 : 500)).json({ error: e.message }); }
  finally { busy = false; }
});

jobSearchApi.post('/preview-query', (req, res) => res.json({ query: buildJobQuery(req.body || {}) }));
