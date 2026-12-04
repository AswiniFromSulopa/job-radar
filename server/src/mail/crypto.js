import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENV_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env');

// ENCRYPTION_KEY protects mailbox passwords and Google tokens. If it is missing, create one and keep it in server/.env.
function key() {
  let hex = process.env.ENCRYPTION_KEY;
  if (!hex && process.env.NODE_ENV === 'production') throw new Error('ENCRYPTION_KEY is not set. Add a 64-character hex value to the server environment variables (never change it afterwards).');
  if (!hex) {
    hex = randomBytes(32).toString('hex');
    fs.appendFileSync(ENV_FILE, `\n# Encrypts mailbox passwords / Google tokens. Do not lose or change it.\nENCRYPTION_KEY=${hex}\n`);
    process.env.ENCRYPTION_KEY = hex;
    console.log('Generated ENCRYPTION_KEY and saved it to server/.env');
  }
  if (hex.length !== 64) throw new Error('ENCRYPTION_KEY must be 64 hex characters');
  return Buffer.from(hex, 'hex');
}

export function encrypt(plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

export function decrypt(payload) {
  const [iv, tag, enc] = payload.split('.').map((p) => Buffer.from(p, 'base64'));
  const d = createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

// Signed token for the unsubscribe link, so nobody can unsubscribe a contact by guessing ids.
const sign = (id) => createHmac('sha256', key()).update(`unsub:${id}`).digest('base64url').slice(0, 22);
export const unsubToken = (id) => `${id}.${sign(id)}`;
export function readUnsubToken(t = '') {
  const [id, sig] = String(t).split('.');
  if (!/^\d+$/.test(id || '') || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(sign(id));
  return a.length === b.length && timingSafeEqual(a, b) ? Number(id) : null;
}
