// Finds candidate profiles for a job through a search API: Serper.dev (default) or Google's Programmable Search JSON API.
// It only reads the title, snippet and link the API returns for public pages - it never opens LinkedIn itself,
// never logs in, and never scrapes Google's result pages.
import axios from 'axios';
import { query } from '../db.js';
import { getSettings } from '../services/settings.js';

const ENDPOINT = process.env.GOOGLE_CSE_URL || 'https://www.googleapis.com/customsearch/v1';
const SERPER = process.env.SERPER_URL || 'https://google.serper.dev/search';
export const DAILY_FREE_LIMIT = 100;
const OTW = /open to work|#opentowork|open for (new )?(opportunities|roles)|looking for (new )?(opportunities|roles)/i;
const STOP = new Set(['senior', 'junior', 'sr', 'jr', 'lead', 'the', 'and', 'for', 'with', 'of', 'in', 'at', 'a', 'an', 'hiring', 'urgent', 'opening', 'required', 'immediate', 'remote', 'full', 'time', 'part', 'job', 'jobs', 'role', 'executive']);

export class SearchError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

const words = (s = '') => s.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9+#.]+/).filter((w) => w.length > 1 && !STOP.has(w));

export function cleanTitle(t = '') {
  return t.replace(/\(.*?\)|\[.*?\]/g, ' ').split(/[-|,–—:/]/)[0].replace(/\b(urgent|hiring|opening|required|immediate)\b/gi, ' ').replace(/\s+/g, ' ').trim();
}

function cityOf(job) {
  const loc = (job.location || '').split(/[,;|(/]/)[0].trim();
  return loc && !/^(india|remote|anywhere|hybrid)$/i.test(loc) ? loc : 'India';
}

export function skillsOf(job) {
  return (job.tags || []).map((t) => t.trim()).filter((t) => t.length >= 2 && t.length <= 24 && !/^(india|remote|full[- ]?time|part[- ]?time|contract|hybrid)$/i.test(t)).slice(0, 3);
}

// site:linkedin.com/in "Job Title" skill skill ("open to work" OR "#opentowork") City
export function buildQuery(job, { location, skills } = {}) {
  const sk = (skills ?? skillsOf(job)).map((s) => (/\s/.test(s) ? `"${s}"` : s));
  return ['site:linkedin.com/in', `"${cleanTitle(job.title)}"`, ...sk, '("open to work" OR "#opentowork")', location || cityOf(job)].join(' ');
}

export function normaliseProfileUrl(link = '') {
  try {
    const u = new URL(link);
    if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/in\/([^/?#]+)/i);
    return m ? `https://www.linkedin.com/in/${decodeURIComponent(m[1]).toLowerCase()}` : null;
  } catch { return null; }
}

// "Priya Sharma - Senior Java Developer - Infosys | LinkedIn"  ->  name / title / company
export function parseResult(item) {
  const url = normaliseProfileUrl(item.link);
  if (!url) return null;
  const meta = item.pagemap?.metatags?.[0] || {};
  const raw = (meta['og:title'] || item.title || '').replace(/\s*[|–-]\s*LinkedIn.*$/i, '').trim();
  const parts = raw.split(/\s+[-–—]\s+/);
  const name = (parts[0] || '').replace(/\b(open to work)\b/gi, '').trim();
  if (!name || /^linkedin$/i.test(name)) return null;
  const snippet = (item.snippet || meta['og:description'] || '').replace(/\s+/g, ' ').trim();
  const loc = snippet.match(/(?:^|·\s*|Location:\s*)([A-Z][\w .'-]+(?:,\s*[A-Z][\w .'-]+){0,2}?)(?:\s*[·.]|\s+\d+\+? connections|$)/);
  const location = (snippet.match(/Location:\s*([^·.]+)/i)?.[1] || loc?.[1] || '').trim().slice(0, 80) || null;
  const text = `${raw} ${snippet}`;
  return {
    name: name.slice(0, 120), title: (parts[1] || '').slice(0, 160) || null, company: (parts[2] || '').slice(0, 160) || null,
    headline: raw.slice(0, 300), location, snippet: snippet.slice(0, 600), profile_url: url,
    open_to_work: OTW.test(text) ? 'signal' : 'unknown',
  };
}

// 0-100: how well a candidate looks like this job.
export function scoreMatch(job, c, skills) {
  const text = `${c.headline || ''} ${c.snippet || ''}`.toLowerCase();
  const tw = words(cleanTitle(job.title));
  const titleHits = tw.filter((w) => text.includes(w));
  const skillHits = skills.filter((s) => text.includes(s.toLowerCase()));
  const city = cityOf(job).toLowerCase();
  const locOk = city !== 'india' && `${c.location || ''} ${text}`.toLowerCase().includes(city);
  const score = Math.round((tw.length ? (titleHits.length / tw.length) * 55 : 25) + (skills.length ? (skillHits.length / skills.length) * 25 : 10) + (locOk ? 10 : /india/i.test(text) ? 4 : 0) + (c.open_to_work === 'signal' ? 10 : 0));
  return { score: Math.min(100, score), matched: [...titleHits, ...skillHits] };
}

export async function bumpUsage(n) {
  const { rows: [r] } = await query(`INSERT INTO search_usage (day, n) VALUES (current_date, $1) ON CONFLICT (day) DO UPDATE SET n = search_usage.n + $1 RETURNING n`, [n]);
  return r.n;
}
export const usageToday = async () => (await query(`SELECT COALESCE((SELECT n FROM search_usage WHERE day = current_date), 0) AS n`)).rows[0].n;

// Which provider is usable right now, or null.
export function providerOf(s) {
  const serper = !!s.serperApiKey, google = !!(s.googleSearchKey && s.googleSearchCx);
  if (s.searchProvider === 'google') return google ? 'google' : serper ? 'serper' : null;
  return serper ? 'serper' : google ? 'google' : null;
}

// Serper: POST {q, gl, num, page} -> { organic: [{title, link, snippet}] }. 1 credit per query of up to 10 results.
async function serperSearch(q, page, key) {
  try {
    const { data } = await axios.post(SERPER, { q, gl: 'in', num: 10, page }, { headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' }, timeout: 20000 });
    return (data.organic || []).map((o) => ({ title: o.title, link: o.link, snippet: o.snippet }));
  } catch (e) {
    const st = e.response?.status, msg = e.response?.data?.message || e.response?.data?.error?.message || e.message;
    if (st === 401 || st === 403) throw new SearchError(`Serper rejected the API key: ${msg}. Check it in Settings.`);
    if (st === 400 && /credit/i.test(msg)) throw new SearchError('Your Serper credits are used up. Top up at serper.dev.', 402);
    if (st === 429) throw new SearchError('Serper rate limit reached. Try again in a minute.', 429);
    throw new SearchError(`Serper search failed: ${msg}`, 502);
  }
}

async function search(q, start, key, cx) {
  try {
    const { data } = await axios.get(ENDPOINT, { params: { key, cx, q, num: 10, start, gl: 'in' }, timeout: 20000 });
    return data.items || [];
  } catch (e) {
    const st = e.response?.status, msg = e.response?.data?.error?.message || e.message;
    if (st === 429 || /quota|rate/i.test(msg)) throw new SearchError('Google search quota reached for today. Try again tomorrow or raise the quota in Google Cloud.', 429);
    if (st === 400 || st === 403) throw new SearchError(`Google rejected the search: ${msg}. Check the API key and Search engine ID in Settings.`);
    throw new SearchError(`Google search failed: ${msg}`, 502);
  }
}

// opts.strict (default true): keep only profiles whose public text shows an open-to-work signal.
export async function findCandidatesForJob(job, { strict = true, pages = 2, userId = null } = {}) {
  const s = await getSettings();
  const provider = providerOf(s);
  if (!provider) throw new SearchError('Add a Serper API key (or a Google search key + engine ID) in Settings first.');
  if ((await usageToday()) + pages > 1000) throw new SearchError('Daily search safety limit (1000) reached.', 429);

  const skills = skillsOf(job);
  const q = buildQuery(job);
  const seen = new Map();
  let fetched = 0;
  for (let p = 0; p < pages; p++) {
    const items = provider === 'serper' ? await serperSearch(q, p + 1, s.serperApiKey) : await search(q, p * 10 + 1, s.googleSearchKey, s.googleSearchCx);
    await bumpUsage(1);
    fetched += items.length;
    for (const it of items) { const c = parseResult(it); if (c && !seen.has(c.profile_url)) seen.set(c.profile_url, c); }
    if (items.length < 10) break;
  }

  let kept = 0, dropped = 0;
  for (const c of seen.values()) {
    if (strict && c.open_to_work !== 'signal') { dropped++; continue; }
    const { rows: [row] } = await query(
      `INSERT INTO candidates (name, headline, title, company, location, profile_url, snippet, open_to_work, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (profile_url) DO UPDATE SET headline = EXCLUDED.headline, title = EXCLUDED.title, company = EXCLUDED.company,
         location = COALESCE(EXCLUDED.location, candidates.location), snippet = EXCLUDED.snippet,
         open_to_work = CASE WHEN EXCLUDED.open_to_work = 'signal' THEN 'signal' ELSE candidates.open_to_work END
       RETURNING id`,
      [c.name, c.headline, c.title, c.company, c.location, c.profile_url, c.snippet, c.open_to_work, userId]);
    const m = scoreMatch(job, c, skills);
    await query(
      `INSERT INTO job_candidates (job_id, candidate_id, score, matched) VALUES ($1,$2,$3,$4)
       ON CONFLICT (job_id, candidate_id) DO UPDATE SET score = EXCLUDED.score, matched = EXCLUDED.matched, found_at = now()`,
      [job.id, row.id, m.score, m.matched]);
    kept++;
  }
  return { query: q, provider, fetched, kept, dropped, usedToday: await usageToday() };
}
