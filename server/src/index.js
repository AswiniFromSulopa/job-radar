import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { initDb } from './db.js';
import { api } from './routes.js';
import { startScheduler } from './scheduler.js';

const app = express();
app.use(cors());
app.use(express.json());
app.use('/api', api);
app.get('/health', (_req, res) => res.json({ ok: true }));

await initDb();
await startScheduler();

const port = Number(process.env.PORT || 4100);
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
