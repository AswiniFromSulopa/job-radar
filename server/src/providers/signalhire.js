// SignalHire (fallback, 2000 credits/month). Used only when a person clicks "Reveal", for one contact at a time.
// SignalHire is asynchronous: we POST the LinkedIn URL plus a callback URL, and later SignalHire POSTs the result to
// /api/provider-callbacks/signalhire/<token>. That means this app must be reachable from the internet
// (set "Public app URL" in Settings - a deployed server or a tunnel such as Cloudflare Tunnel / ngrok).
import axios from 'axios';
import crypto from 'node:crypto';
import { query } from '../db.js';
import { getSettings } from '../services/settings.js';
import { upsertContact } from '../services/contacts.js';
import { ProviderError } from './rocketreach.js';

const BASE = process.env.SIGNALHIRE_URL || 'https://www.signalhire.com/api/v1';

export const usedThisMonth = async () =>
  (await query(`SELECT COALESCE(sum(n),0)::int AS n FROM provider_usage WHERE provider='signalhire' AND created_at >= date_trunc('month', now())`)).rows[0].n;

export async function status() {
  const s = await getSettings();
  return { configured: !!s.signalhireApiKey, callbackReady: /^https:\/\//i.test(s.publicBaseUrl || ''), used: await usedThisMonth(), limit: Number(s.signalhireMonthlyLimit) || 2000 };
}

// contactId, or jobId (reveals the person who posted the job).
export async function revealRequest({ contactId, jobId }, userId) {
  const s = await getSettings();
  if (!s.signalhireApiKey) throw new ProviderError('Add your SignalHire API key in Settings first.');
  if (!/^https:\/\//i.test(s.publicBaseUrl || '')) throw new ProviderError('SignalHire sends its answer to a public web address. Set "Public app URL" (https) in Settings, e.g. a Cloudflare Tunnel or your deployed server.');
  if ((await usedThisMonth()) >= (Number(s.signalhireMonthlyLimit) || 2000)) throw new ProviderError('Monthly SignalHire limit reached (set in Settings).', 429);

  let contact;
  if (contactId) contact = (await query('SELECT * FROM contacts WHERE id = $1', [contactId])).rows[0];
  else {
    const { rows: [j] } = await query('SELECT * FROM jobs WHERE id = $1', [jobId]);
    if (!j?.poster_profile_url) throw new ProviderError('This job post has no poster profile to look up.');
    const id = await upsertContact({ companyId: j.company_id, jobId: j.id, name: j.poster_name, title: j.poster_title, profileUrl: j.poster_profile_url, role: 'recruiter', source: 'Job post' });
    void id;
    contact = (await query('SELECT * FROM contacts WHERE company_id = $1 AND profile_url = $2 LIMIT 1', [j.company_id, j.poster_profile_url])).rows[0];
  }
  if (!contact) throw new ProviderError('Contact not found.');
  if (contact.email && contact.phone) throw new ProviderError('This contact already has an email and phone.');
  const item = contact.profile_url || contact.email;
  if (!item) throw new ProviderError('SignalHire needs a LinkedIn profile URL or an email for this person.');

  const dup = (await query(`SELECT id FROM provider_requests WHERE provider='signalhire' AND contact_id=$1 AND status='pending' AND created_at > now() - interval '1 hour'`, [contact.id])).rows[0];
  if (dup) return { requestId: dup.id, contactId: contact.id, pending: true };

  const token = crypto.randomBytes(24).toString('hex');
  const { rows: [r] } = await query(`INSERT INTO provider_requests (provider, token, item, contact_id, job_id, user_id) VALUES ('signalhire',$1,$2,$3,$4,$5) RETURNING id`,
    [token, item, contact.id, jobId || contact.job_id || null, userId || null]);
  try {
    await axios.post(`${BASE}/candidate/search`, { items: [item], callbackUrl: `${s.publicBaseUrl.replace(/\/+$/, '')}/api/provider-callbacks/signalhire/${token}` },
      { headers: { apikey: s.signalhireApiKey, 'Content-Type': 'application/json' }, timeout: 30000 });
  } catch (e) {
    const st = e.response?.status, msg = e.response?.data?.message || e.response?.data?.error || e.message;
    await query(`UPDATE provider_requests SET status='failed', note=$2, finished_at=now() WHERE id=$1`, [r.id, String(msg).slice(0, 200)]);
    if (st === 401 || st === 403) throw new ProviderError(`SignalHire rejected the API key or plan: ${msg}`);
    if (st === 402) throw new ProviderError('SignalHire credits are used up.', 402);
    if (st === 429) throw new ProviderError('SignalHire rate limit reached. Try again shortly.', 429);
    throw new ProviderError(`SignalHire request failed: ${msg}`, 502);
  }
  return { requestId: r.id, contactId: contact.id, pending: true };
}

// Called by SignalHire. The unguessable token in the URL is the authentication.
export async function handleCallback(token, body) {
  const { rows: [req] } = await query(`SELECT * FROM provider_requests WHERE token = $1 AND provider = 'signalhire'`, [token]);
  if (!req) return false;
  if (req.status !== 'pending') return true;
  const entry = (Array.isArray(body) ? body : [body]).find(Boolean) || {};
  const cand = entry.candidate;
  const contacts = cand?.contacts || [];
  const email = contacts.find((c) => c.type === 'email')?.value;
  const phone = contacts.find((c) => c.type === 'phone')?.value;
  if (entry.status === 'success' && (email || phone)) {
    try {
      await query(`UPDATE contacts SET email = COALESCE(email, $2), phone = COALESCE(phone, $3), title = COALESCE(title, $4),
                     source = CASE WHEN source LIKE '%SignalHire%' THEN source ELSE source || ' + SignalHire' END WHERE id = $1`,
        [req.contact_id, email?.toLowerCase() || null, phone || null, cand.headLine?.slice(0, 120) || null]);
    } catch { /* the same email already exists on another contact of this company */ }
    await query(`INSERT INTO provider_usage (provider, kind, n, job_id, user_id) VALUES ('signalhire','reveal',1,$1,$2)`, [req.job_id, req.user_id]);
    await query(`UPDATE provider_requests SET status='done', finished_at=now() WHERE id=$1`, [req.id]);
  } else {
    const failed = entry.status && !['not_found', 'success'].includes(entry.status);
    await query(`UPDATE provider_requests SET status=$2, note=$3, finished_at=now() WHERE id=$1`, [req.id, failed ? 'failed' : 'not_found', entry.status || 'no contact details found']);
  }
  return true;
}
