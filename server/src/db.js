import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'), quiet: true });

// Local: PGHOST/PGUSER/... as before. Hosted (Neon, Supabase, Railway, Render): one DATABASE_URL.
// SSL is switched on automatically for hosted URLs; force it on/off with PGSSL=true|false.
const url = process.env.DATABASE_URL;
const hosted = url ? !/@(localhost|127\.0\.0\.1)[:/]/.test(url) : false;
const ssl = process.env.PGSSL ? process.env.PGSSL === 'true' : hosted;
// pg handles SSL through the options below, so drop the URL's sslmode / channel_binding hints (Neon adds both).
function cleanUrl(u) {
  try { const x = new URL(u); ['sslmode', 'channel_binding'].forEach((k) => x.searchParams.delete(k)); return x.toString(); } catch { return u; }
}
export const pool = new pg.Pool({
  ...(url
    ? { connectionString: cleanUrl(url) }
    : { host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE }),
  ...(ssl ? { ssl: { rejectUnauthorized: false } } : {}),
  max: Number(process.env.PG_POOL_MAX || 10),
});

export const query = (text, params) => pool.query(text, params);

export async function initDb() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  await pool.query(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
}
