import nodemailer from 'nodemailer';
import { decrypt } from './crypto.js';
import { sendViaGmail, verifyGoogle } from './google.js';

export const fromHeader = (name, email) => (name ? `"${name.replace(/"/g, '')}" <${email}>` : email);

const transports = new Map();
function smtpTransport(a) {
  const k = `${a.host}:${a.port}:${a.secure}:${a.username}:${a.password_enc}`;
  const hit = transports.get(a.id);
  if (hit?.k === k) return hit.t;
  hit?.t.close();
  const t = nodemailer.createTransport({
    host: a.host, port: a.port, secure: a.secure,
    auth: { user: a.username, pass: decrypt(a.password_enc) },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  });
  transports.set(a.id, { k, t });
  return t;
}

// `a` is a mail_accounts row. Google accounts use the Gmail API, the rest SMTP. `as` overrides the From address/name.
export async function sendMail(a, mail, as = {}) {
  const msg = { from: fromHeader(as.fromName ?? a.from_name, as.fromEmail || a.from_email), ...mail };
  if (a.provider === 'google') {
    if (!a.refresh_token_enc) throw Object.assign(new Error('Gmail is not connected. Reconnect the mailbox.'), { code: 'EAUTH' });
    return sendViaGmail(a.refresh_token_enc, msg);
  }
  const info = await smtpTransport(a).sendMail(msg);
  return { messageId: info.messageId };
}

export async function verifyAccount(a) {
  if (a.provider === 'google') {
    if (!a.refresh_token_enc) throw Object.assign(new Error('Gmail is not connected.'), { code: 'EAUTH' });
    return verifyGoogle(a.refresh_token_enc);
  }
  await smtpTransport(a).verify();
}

// auth => account problem (pause campaign); rejected => bad recipient (no retry); temporary => retry with backoff
export function classifyError(err) {
  const message = String(err?.message ?? 'Unknown error').slice(0, 500);
  if (err?.code === 'EAUTH' || err?.responseCode === 535 || err?.responseCode === 534) return { kind: 'auth', message };
  if (err?.responseCode >= 550 && err?.responseCode < 560) return { kind: 'rejected', message };
  if (err?.code === 'EENVELOPE') return { kind: 'rejected', message };
  return { kind: 'temporary', message };
}
