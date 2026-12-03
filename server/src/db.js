import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'), quiet: true });

export const pool = new pg.Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
});

export const query = (text, params) => pool.query(text, params);

export async function initDb() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  await pool.query(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
}
