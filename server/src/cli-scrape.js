import 'dotenv/config';
import { initDb, pool } from './db.js';
import { runScrape } from './services/runner.js';

await initDb();
const r = await runScrape('cli');
console.log(JSON.stringify(r, null, 2));
await pool.end();
