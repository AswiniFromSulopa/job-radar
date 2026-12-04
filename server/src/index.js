import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { initDb } from './db.js';
import { api } from './routes.js';
import { startScheduler } from './scheduler.js';
import { startMailWorker } from './mail/worker.js';

const app = express();
app.set('trust proxy', 1); // behind Vercel / Render / Railway proxies
app.use(cors());
app.use(express.json());
app.use('/api', api);
app.get('/health', (_req, res) => res.json({ ok: true }));

await initDb();
await startScheduler();
await startMailWorker();
// Free rules-based lead status: score new jobs now, then keep it fresh every 30 minutes.
import('./leads/scoring.js').then(({ scoreStale }) => {
  const run = () => scoreStale().then((n) => n && console.log(`[leads] scored ${n} job(s)`)).catch((e) => console.error('[leads]', e.message));
  run(); setInterval(run, 30 * 60 * 1000);
});

const port = Number(process.env.PORT || 4100);
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
