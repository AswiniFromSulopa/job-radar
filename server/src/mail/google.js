import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { decrypt } from './crypto.js';

// Gmail API sending for a mailbox the user connected with "Connect Google". Permissions: send + list send-as aliases only
// (the app can never read the inbox).
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const GMAIL_SETTINGS_SCOPE = 'https://www.googleapis.com/auth/gmail.settings.basic';
const SCOPES = ['openid', 'email', GMAIL_SEND_SCOPE, GMAIL_SETTINGS_SCOPE];

export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const appUrl = () => (process.env.APP_URL || 'http://localhost:5174').replace(/\/$/, '');
export const redirectUri = () => `${appUrl()}/api/mail/google/callback`;

// Error shape understood by classifyError() in mailer.js.
export class GoogleError extends Error {
  constructor(message, code, responseCode) { super(message); this.code = code; this.responseCode = responseCode; }
}

export function authUrl(state, hint) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || '', redirect_uri: redirectUri(), response_type: 'code',
    scope: SCOPES.join(' '), access_type: 'offline', prompt: 'select_account consent', state,
  });
  if (hint) p.set('login_hint', hint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenRequest(body) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID || '', client_secret: process.env.GOOGLE_CLIENT_SECRET || '', ...body }),
    signal: AbortSignal.timeout(15000),
  });
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) };
}

export async function exchangeCode(code) {
  const r = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() });
  if (!r.ok) throw new Error(r.json.error_description || r.json.error || 'Google rejected the sign-in');
  return r.json;
}

export async function userEmail(accessToken) {
  const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.email) throw new Error('Could not read your Google email address');
  return j.email.toLowerCase();
}

export async function revokeToken(token) {
  await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }), signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}

const cache = new Map();
export async function accessTokenFor(refreshTokenEnc, force = false) {
  const hit = cache.get(refreshTokenEnc);
  if (!force && hit && hit.exp > Date.now() + 60_000) return hit.token;
  const r = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(refreshTokenEnc) });
  if (!r.ok) {
    cache.delete(refreshTokenEnc);
    if (r.status === 400 || r.status === 401) throw new GoogleError('Google access was revoked or expired. Reconnect the mailbox.', 'EAUTH');
    throw new GoogleError(`Google token service error (${r.status})`);
  }
  cache.set(refreshTokenEnc, { token: r.json.access_token, exp: Date.now() + Number(r.json.expires_in || 3600) * 1000 });
  return r.json.access_token;
}

// Addresses this mailbox may send as. Gmail ignores any other From address.
export async function listAliases(refreshTokenEnc) {
  const token = await accessTokenFor(refreshTokenEnc);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs', { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 403 && /scope/i.test(j.error?.message || '')) throw new GoogleError('Missing alias permission. Reconnect and tick every permission box.', 'EAUTH');
    throw new GoogleError(j.error?.message || `Could not read aliases (${res.status})`, res.status === 401 || res.status === 403 ? 'EAUTH' : undefined);
  }
  return (j.sendAs || []).map((a) => ({
    email: a.sendAsEmail.toLowerCase(), name: a.displayName || '', isPrimary: !!a.isPrimary,
    verified: !!a.isPrimary || !a.verificationStatus || a.verificationStatus === 'accepted',
  }));
}

export const verifyGoogle = (refreshTokenEnc) => accessTokenFor(refreshTokenEnc, true).then(() => undefined);

export async function sendViaGmail(refreshTokenEnc, mail) {
  const raw = await new MailComposer(mail).compile().build();
  const body = JSON.stringify({ raw: raw.toString('base64url') });
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessTokenFor(refreshTokenEnc, attempt > 0);
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(30000),
    }).catch((e) => { throw new GoogleError(`Network error talking to Gmail: ${e.message}`, 'ECONNECTION'); });
    if (res.ok) return { messageId: (await res.json()).id };
    if (res.status === 401 && attempt === 0) continue;
    const j = await res.json().catch(() => ({}));
    const reason = j.error?.errors?.[0]?.reason || '';
    const msg = j.error?.message || `Gmail error ${res.status}`;
    if (res.status === 401) throw new GoogleError('Gmail rejected the login. Reconnect the mailbox.', 'EAUTH');
    if (res.status === 403 && /rateLimit|dailyLimit|quota/i.test(reason)) throw new GoogleError(`Gmail sending limit reached: ${msg}`);
    if (res.status === 403) throw new GoogleError(`Gmail permission problem: ${msg}. Reconnect the mailbox.`, 'EAUTH');
    if (res.status === 429) throw new GoogleError(`Gmail rate limit: ${msg}`);
    if (res.status === 400 && /size|large|payload|limit/i.test(msg)) throw new GoogleError(`Gmail refused the message: ${msg}. Use smaller attachments.`);
    if (res.status === 400) throw new GoogleError(msg, undefined, 550);
    throw new GoogleError(msg);
  }
  throw new GoogleError('Gmail send failed');
}
