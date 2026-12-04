// Lead status for each job post: hot / warm / nurture / cold.
//  - "rules": instant, free, always available - freshness, how reachable the company is, how much it is hiring.
//  - "ai":    an OpenRouter model (free models work) reads a compact fact sheet and returns status + a short reason.
// No contact emails or phone numbers are ever sent to the AI - only job/company facts.
import axios from 'axios';
import { query } from '../db.js';
import { getSettings } from '../services/settings.js';

export const STATUSES = ['hot', 'warm', 'nurture', 'cold'];
const OPENROUTER = process.env.OPENROUTER_URL || 'https://openrouter.ai/api/v1';
export class LeadError extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

export const statusFor = (score) => (score >= 65 ? 'hot' : score >= 45 ? 'warm' : score >= 25 ? 'nurture' : 'cold');

const FACTS_SQL = `
  SELECT j.id, j.title, j.company_name, j.location, j.job_type, j.experience, j.source, j.lead_method,
         EXTRACT(EPOCH FROM now() - COALESCE(j.posted_at, j.first_seen_at)) / 3600 AS age_h,
         (j.posted_at IS NULL) AS posted_estimated,
         (j.salary IS NOT NULL AND j.salary <> '') AS has_salary,
         length(COALESCE(j.description, '')) AS desc_len,
         (j.poster_name IS NOT NULL OR j.poster_email IS NOT NULL) AS has_poster,
         (c.website IS NOT NULL) AS has_site, c.size,
         (SELECT count(*)::int FROM jobs o WHERE o.company_id = j.company_id AND COALESCE(o.posted_at, o.first_seen_at) > now() - interval '30 days') AS openings,
         (SELECT count(*)::int FROM contacts x WHERE x.company_id = j.company_id AND x.email IS NOT NULL AND x.contact_status = 'active') AS emails,
         (SELECT count(*)::int FROM contacts x WHERE x.company_id = j.company_id AND x.role IN ('recruiter','hr')) AS hr,
         (SELECT count(*)::int FROM contacts x WHERE x.company_id = j.company_id AND x.role = 'decision_maker') AS dm
  FROM jobs j LEFT JOIN companies c ON c.id = j.company_id`;

export function rulesScore(f) {
  const parts = [];
  const add = (pts, why) => { if (pts) parts.push([pts, why]); };
  const age = Number(f.age_h);
  add(age <= 24 ? 30 : age <= 72 ? 22 : age <= 168 ? 12 : age <= 720 ? 4 : 0, age <= 24 ? 'posted in the last day' : age <= 72 ? 'posted in the last 3 days' : age <= 168 ? 'posted this week' : age <= 720 ? 'posted this month' : '');
  add(f.emails ? 20 : 0, 'has a contact email');
  add(f.hr ? 8 : 0, 'HR/recruiter known');
  add(f.dm ? 8 : 0, 'decision maker known');
  add(f.has_poster ? 6 : 0, 'poster named');
  add(f.openings >= 5 ? 15 : f.openings >= 2 ? 10 : 5, f.openings >= 2 ? `${f.openings} open roles` : '');
  add(f.has_salary ? 4 : 0, 'salary listed');
  add(f.desc_len > 400 ? 4 : 0, 'detailed description');
  add(f.has_site ? 3 : 0, 'company website known');
  const score = Math.min(100, parts.reduce((a, [p]) => a + p, 0));
  const why = parts.filter(([p, w]) => p >= 6 && w).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, w]) => w);
  if (!f.emails && !f.hr && !f.dm) why.push('no contact yet');
  return { score, status: statusFor(score), reason: why.join(', ') || 'little signal', method: 'rules' };
}

async function save(id, r) {
  await query(`UPDATE jobs SET lead_status = $2, lead_score = $3, lead_reason = $4, lead_method = $5, lead_scored_at = now() WHERE id = $1`,
    [id, r.status, r.score, r.reason?.slice(0, 300) || null, r.method]);
}

// Rules pass over jobs never scored or scored over `staleMinutes` ago. AI and manual results are kept.
export async function scoreStale({ limit = 3000, staleMinutes = 60 } = {}) {
  const { rows } = await query(
    `${FACTS_SQL} WHERE (j.lead_scored_at IS NULL OR j.lead_scored_at < now() - ($2 || ' minutes')::interval)
       AND COALESCE(j.lead_method, 'rules') = 'rules' ORDER BY COALESCE(j.posted_at, j.first_seen_at) DESC LIMIT $1`, [limit, String(staleMinutes)]);
  for (const f of rows) await save(f.id, rulesScore(f));
  return rows.length;
}

export async function rescoreRules(ids) {
  const { rows } = await query(`${FACTS_SQL} WHERE j.id = ANY($1::int[])`, [ids]);
  for (const f of rows) await save(f.id, rulesScore(f));
  return rows.length;
}

// ---------- AI ----------
function sheet(f, rules) {
  const age = Number(f.age_h);
  return {
    job_title: f.title, company: f.company_name, location: f.location, job_type: f.job_type, experience: f.experience,
    posted: age < 1 ? 'within the last hour' : age < 48 ? `${Math.round(age)} hours ago` : `${Math.round(age / 24)} days ago`,
    posted_date_is_estimated: f.posted_estimated, salary_listed: f.has_salary, description_chars: f.desc_len,
    open_roles_at_company_last_30d: f.openings, company_website_known: f.has_site, company_size: f.size || 'unknown',
    contacts: { hr_or_recruiter: f.hr, decision_makers: f.dm, with_email: f.emails }, job_poster_named: f.has_poster,
    rule_based_score: rules.score,
  };
}

const SYSTEM = `You grade B2B sales leads for a team that sells hiring / recruitment services to companies that are hiring.
Each lead is one job post. Reply with ONLY a JSON object: {"status":"hot|warm|nurture|cold","score":0-100,"reason":"max 20 words"}.
hot = actively hiring right now, fresh post, several open roles or urgent, and a reachable HR/decision maker -> contact today.
warm = clearly hiring and reasonably fresh, some reachability or a single strong role -> contact this week.
nurture = hiring but stale, low volume, or nobody reachable yet -> follow up later / enrich first.
cold = unlikely to need help (very old, vague, or irrelevant).
Base the answer only on the facts given.`;

export function parseAi(text = '') {
  const m = text.match(/\{[\s\S]*?\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const status = String(o.status || '').toLowerCase().trim();
    if (!STATUSES.includes(status)) return null;
    const score = Math.max(0, Math.min(100, Math.round(Number(o.score))));
    return { status, score: Number.isFinite(score) ? score : null, reason: String(o.reason || '').slice(0, 300) };
  } catch { return null; }
}

async function ask(model, key, facts) {
  try {
    const { data } = await axios.post(`${OPENROUTER}/chat/completions`,
      { model, temperature: 0.1, max_tokens: 200, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(facts) }] },
      { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'JobRadar' }, timeout: 45000 });
    return data.choices?.[0]?.message?.content || '';
  } catch (e) {
    const st = e.response?.status, msg = e.response?.data?.error?.message || e.message;
    if (st === 401) throw new LeadError('OpenRouter rejected the API key. Check it in Settings.');
    if (st === 402) throw new LeadError('OpenRouter says this model needs credits. Pick a ":free" model in Settings.', 402);
    if (st === 404) throw new LeadError(`OpenRouter model not found or unavailable: ${model}. Pick another in Settings.`);
    if (st === 429) throw new LeadError('OpenRouter rate limit reached (free models are limited). Wait a minute and try again.', 429);
    throw new LeadError(`OpenRouter request failed: ${msg}`, 502);
  }
}

// Returns { done, failed, error } - jobs that fail keep their rules score.
export async function scoreWithAi(ids, { onlyFresh = false } = {}) {
  const s = await getSettings();
  if (!s.openrouterApiKey) throw new LeadError('Add your OpenRouter API key in Settings first.');
  const { rows } = await query(`${FACTS_SQL} WHERE j.id = ANY($1::int[])`, [ids.slice(0, 60)]);
  let done = 0, failed = 0, error = null, consecutive = 0;
  for (const f of rows) {
    const rules = rulesScore(f);
    try {
      const ai = parseAi(await ask(s.openrouterModel, s.openrouterApiKey, sheet(f, rules)));
      if (!ai) throw new LeadError('The model did not return a valid answer.');
      await save(f.id, { status: ai.status, score: ai.score ?? rules.score, reason: ai.reason, method: 'ai' });
      done++; consecutive = 0;
    } catch (e) {
      failed++; error = e.message; consecutive++;
      await save(f.id, rules).catch(() => {});
      if (e.status === 429 || e.status === 402 || e.message.includes('API key') || consecutive >= 3) break;
    }
    await new Promise((r) => setTimeout(r, 1200)); // stay under free-tier rate limits
  }
  return { done, failed, error };
}

export async function freeModels() {
  const { data } = await axios.get(`${OPENROUTER}/models`, { timeout: 20000 });
  return (data.data || []).filter((m) => Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0)
    .map((m) => ({ id: m.id, name: m.name, context: m.context_length })).sort((a, b) => (b.context || 0) - (a.context || 0)).slice(0, 40);
}

export async function setManual(id, status) {
  if (!STATUSES.includes(status)) throw new LeadError('Invalid status');
  await save(id, { status, score: { hot: 85, warm: 60, nurture: 35, cold: 10 }[status], reason: 'Set by a team member', method: 'manual' });
}
