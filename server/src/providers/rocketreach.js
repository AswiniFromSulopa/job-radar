// RocketReach (paid, you already have an account). Two steps so credits are only spent on people worth it:
//   1. person/search by employer + HR/leadership titles  -> names, titles, LinkedIn URLs   (no credits)
//   2. person/lookup for the best few people              -> emails / phones               (1 lookup credit each)
// People that are not looked up are still saved with their LinkedIn URL, so SignalHire can reveal them later on demand.
import axios from 'axios';
import { query } from '../db.js';
import { classifyTitle, upsertContact } from '../services/contacts.js';
import { getSettings } from '../services/settings.js';

const BASE = process.env.ROCKETREACH_URL || 'https://api.rocketreach.co/api/v2';
const TITLES = ['HR', 'Human Resources', 'Talent Acquisition', 'Recruiter', 'Recruitment', 'People', 'Founder', 'CEO', 'Director', 'Head of', 'Vice President', 'General Manager'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export class ProviderError extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

const http = (key) => axios.create({ baseURL: BASE, timeout: 30000, headers: { 'Api-Key': key, 'Content-Type': 'application/json' } });
const explain = (e) => {
  const st = e.response?.status, msg = e.response?.data?.detail || e.response?.data?.message || e.message;
  if (st === 401 || st === 403) return new ProviderError(`RocketReach rejected the API key or plan: ${msg}`);
  if (st === 402) return new ProviderError('RocketReach credits are used up.', 402);
  if (st === 429) return new ProviderError('RocketReach rate limit reached. Try again shortly.', 429);
  return new ProviderError(`RocketReach request failed: ${msg}`, 502);
};

function bestEmail(emails = []) {
  const rank = (e) => (e.smtp_valid === 'valid' ? 0 : e.grade?.startsWith('A') ? 1 : 2) + (e.type === 'professional' ? 0 : 3);
  const list = emails.filter((e) => e.email).sort((a, b) => rank(a) - rank(b));
  return list[0] ? { email: list[0].email, status: list[0].smtp_valid === 'valid' ? 'valid' : list[0].grade ? `grade ${list[0].grade}` : null } : null;
}

async function lookup(h, id) {
  let { data } = await h.get('/person/lookup', { params: { id } });
  for (let i = 0; i < 8 && ['searching', 'waiting', 'progress'].includes(data.status); i++) {
    await sleep(2500);
    ({ data } = await h.get('/person/checkStatus', { params: { ids: id } }).then((r) => ({ data: Array.isArray(r.data) ? r.data[0] : r.data })));
  }
  return data;
}

export async function rocketreachFind(company, { jobId = null, userId = null } = {}) {
  const s = await getSettings();
  if (!s.rocketreachApiKey) throw new ProviderError('Add your RocketReach API key in Settings first.');
  const h = http(s.rocketreachApiKey);
  const max = Math.min(Math.max(Number(s.rocketreachLookups) || 3, 0), 10);
  let profiles;
  try {
    ({ data: { profiles } } = await h.post('/person/search', { query: { current_employer: [company.name], current_title: TITLES }, start: 1, page_size: 10 }));
  } catch (e) { throw explain(e); }

  const ranked = (profiles || []).map((p) => ({ p, role: classifyTitle(p.current_title || '') })).filter((x) => x.role !== 'other')
    .sort((a, b) => ['recruiter', 'hr', 'decision_maker'].indexOf(a.role) - ['recruiter', 'hr', 'decision_maker'].indexOf(b.role));
  let saved = 0, revealed = 0;
  const notes = [];
  for (const [i, { p }] of ranked.entries()) {
    const base = { companyId: company.id, jobId, name: p.name, title: p.current_title, profileUrl: p.linkedin_url, source: 'RocketReach' };
    let c = { ...base };
    if (i < max) {
      try {
        const d = await lookup(h, p.id);
        const e = bestEmail(d.emails), phone = d.phones?.[0]?.number;
        c = { ...base, email: e?.email, emailStatus: e?.status, phone };
        await query(`INSERT INTO provider_usage (provider, kind, n, job_id, user_id) VALUES ('rocketreach','lookup',1,$1,$2)`, [jobId, userId]);
        revealed++;
      } catch (e) { notes.push(explain(e).message); if (e.response?.status === 402 || e.response?.status === 429) break; }
    }
    if (await upsertContact(c)) saved++;
  }
  if (!ranked.length) notes.push('RocketReach found no HR or leadership profiles for this company.');
  return { saved, revealed, found: ranked.length, notes };
}
