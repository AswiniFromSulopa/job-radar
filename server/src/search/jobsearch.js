// "Search the web for jobs": runs a Serper (Google) query such as
//   site:naukri.com python developer pune
// restricted to the last 24h / 3 days / week / month, then saves each hit as a job.
// With `extract` on, each result page is fetched ONCE with a normal request (like opening it in a browser) and read for
// schema.org JobPosting data. If a site refuses (403 / login wall / captcha) we do not try to get around it:
// the job is saved from the search result's own title and snippet instead.
import axios from 'axios';
import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { getSettings } from '../services/settings.js';
import { saveJob } from '../services/runner.js';
import { isIndia } from '../services/india.js';
import { bumpUsage, SearchError, usageToday } from '../candidates/finder.js';
import { collectJobPostings, jobLocation } from '../scrapers/website.js';
import { get, sleep, stripHtml } from '../scrapers/http.js';

const SERPER = process.env.SERPER_URL || 'https://google.serper.dev/search';
export const FRESHNESS = { '24h': 'qdr:d', '3d': 'qdr:d3', '7d': 'qdr:w', '30d': 'qdr:m', any: null };
const md5 = (s) => crypto.createHash('md5').update(String(s)).digest('hex');
const asArray = (x) => (Array.isArray(x) ? x : x ? [x] : []);

export function normaliseSite(s = '') {
  return s.trim().replace(/^https?:\/\//i, '').replace(/^site:/i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();
}
export const buildJobQuery = ({ site, keywords, location }) =>
  [site ? `site:${normaliseSite(site)}` : '', keywords?.trim() || '', location?.trim() || ''].filter(Boolean).join(' ');

// "3 days ago" / "5 hours ago" / "Dec 2, 2026" -> Date
export function parseWhen(s) {
  if (!s) return null;
  const m = String(s).match(/(\d+)\s*(minute|hour|day|week|month)s?\s+ago/i);
  if (m) {
    const ms = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6 }[m[2].toLowerCase()];
    return new Date(Date.now() - Number(m[1]) * ms);
  }
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

const BRAND = /\b(naukri(\.com)?|linkedin|indeed(\.co\.in|\.com)?|shine(\.com)?|foundit|monster|glassdoor|instahyre|apna|internshala|cutshort|wellfound|timesjobs|simplyhired|jooble)\b/i;

// Best-effort title / company / location from a search-result title like
// "Python Developer - Acme Corp - Pune | Naukri.com" or "Acme hiring Python Developer in Pune, India | LinkedIn".
export function parseTitle(raw = '') {
  let t = raw.replace(/\s+/g, ' ').trim();
  const parts = t.split(/\s+[|]\s+|\s+[-–—]\s+/).map((p) => p.trim()).filter((p) => p && !BRAND.test(p.replace(/\bjobs?\b/gi, '').trim()) || p.split(' ').length > 4);
  t = parts.join(' - ');
  let title = t, company = null, location = null;
  let m;
  if ((m = t.match(/^(.+?) hiring (.+?)(?: in (.+))?$/i))) { company = m[1]; title = m[2]; location = m[3] || null; }
  else if ((m = t.match(/^(.+?)\s+(?:job|jobs|vacancy)\s+in\s+(.+?)\s+at\s+(.+)$/i))) { title = m[1]; location = m[2]; company = m[3]; }
  else if ((m = t.match(/^(.+?) at (.+)$/i))) { title = m[1]; company = m[2].split(' - ')[0]; }
  else if (parts.length >= 2) { title = parts[0]; company = parts[1]; location = parts[2] || null; }
  const clean = (x) => (x ? x.replace(/\s*\.\.\.$/, '').replace(/\s+/g, ' ').trim().slice(0, 160) || null : null);
  return { title: clean(title) || raw.slice(0, 160), company: clean(company), location: clean(location) };
}

async function serper(q, page, tbs, key) {
  try {
    const { data } = await axios.post(SERPER, { q, gl: 'in', hl: 'en', num: 10, page, ...(tbs ? { tbs } : {}) },
      { headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' }, timeout: 20000 });
    return (data.organic || []).map((o) => ({ title: o.title, link: o.link, snippet: o.snippet, date: o.date }));
  } catch (e) {
    const st = e.response?.status, msg = e.response?.data?.message || e.message;
    if (st === 401 || st === 403) throw new SearchError(`Serper rejected the API key: ${msg}. Check it in Settings.`);
    if (st === 400 && /credit/i.test(msg)) throw new SearchError('Your Serper credits are used up. Top up at serper.dev.', 402);
    if (st === 429) throw new SearchError('Serper rate limit reached. Try again in a minute.', 429);
    throw new SearchError(`Serper search failed: ${msg}`, 502);
  }
}

// Read one result page. Returns a partial job or null (blocked / nothing structured on it).
async function extractPage(url) {
  try {
    const { data, request } = await get(url);
    const $ = cheerio.load(data);
    for (const el of $('script[type="application/ld+json"]').toArray()) {
      let json; try { json = JSON.parse($(el).contents().text()); } catch { continue; }
      const j = collectJobPostings(json)[0];
      if (!j) continue;
      const org = j.hiringOrganization || {};
      const sal = j.baseSalary?.value;
      return {
        title: j.title, companyName: typeof org === 'string' ? org : org.name, companyWebsite: org.sameAs || org.url || null,
        logo: org.logo?.url || (typeof org.logo === 'string' ? org.logo : null),
        location: jobLocation(j.jobLocation) || (j.jobLocationType === 'TELECOMMUTE' ? 'Remote' : null),
        jobType: asArray(j.employmentType).join(', ') || null,
        experience: j.experienceRequirements?.monthsOfExperience ? `${Math.round(j.experienceRequirements.monthsOfExperience / 12)}+ years` : null,
        salary: sal ? `${j.baseSalary.currency || ''} ${sal.minValue ?? sal.value ?? ''}${sal.maxValue ? ' - ' + sal.maxValue : ''}`.trim() : null,
        description: stripHtml(j.description || ''), postedAt: j.datePosted ? new Date(j.datePosted) : null,
        tags: typeof j.skills === 'string' ? j.skills.split(/[,;]/).map((s) => s.trim()).filter(Boolean).slice(0, 12) : [],
        finalUrl: request?.res?.responseUrl || url,
      };
    }
    const og = (p) => $(`meta[property="${p}"]`).attr('content');
    const desc = og('og:description') || $('meta[name="description"]').attr('content');
    return desc && desc.length > 80 ? { description: desc.trim(), finalUrl: request?.res?.responseUrl || url } : null;
  } catch { return null; }
}

/**
 * opts: { site, keywords, location, freshness: '24h'|'3d'|'7d'|'30d'|'any', pages: 1-3, extract: bool, indiaOnly: bool }
 * Returns { query, fetched, results: [{ title, company, location, url, status: 'new'|'existing'|'skipped', detail: 'full'|'snippet', note }] }
 */
export async function searchJobs(opts, { onProgress } = {}) {
  const s = await getSettings();
  if (!s.serperApiKey) throw new SearchError('Add your Serper API key in Settings first (Candidate search section).');
  const site = normaliseSite(opts.site || '');
  const q = buildJobQuery({ ...opts, site });
  if (!site && !opts.keywords?.trim()) throw new SearchError('Enter a site, keywords, or both.');
  if (!(opts.freshness in FRESHNESS)) opts.freshness = '24h';
  const pages = Math.min(Math.max(Number(opts.pages) || 1, 1), 3);
  if ((await usageToday()) + pages > 1000) throw new SearchError('Daily search safety limit (1000) reached.', 429);

  const hits = new Map();
  for (let p = 1; p <= pages; p++) {
    const items = await serper(q, p, FRESHNESS[opts.freshness], s.serperApiKey);
    await bumpUsage(1);
    for (const it of items) if (it.link && !hits.has(it.link)) hits.set(it.link, it);
    if (items.length < 10) break;
  }

  const label = site || 'web';
  const source = `search:${label}`;
  const results = [];
  let n = 0, fetchedPages = 0;
  for (const it of hits.values()) {
    onProgress?.(++n, hits.size);
    const t = parseTitle(it.title);
    let job = { title: t.title, companyName: t.company, location: t.location, description: it.snippet || null, postedAt: parseWhen(it.date), tags: [], url: it.link };
    let detail = 'snippet';
    if (opts.extract && fetchedPages < 30) {
      fetchedPages++;
      const x = await extractPage(it.link);
      if (x) {
        job = { ...job, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))) };
        job.url = x.finalUrl || it.link;
        detail = x.title ? 'full' : 'page';
      }
      await sleep(600 + Math.random() * 600);
    }
    const res = { title: job.title, company: job.companyName || null, location: job.location || null, url: job.url, detail };
    if (opts.indiaOnly !== false && job.location && !isIndia(job.location)) { results.push({ ...res, status: 'skipped', note: 'Not in India' }); continue; }
    if (!job.title) { results.push({ ...res, status: 'skipped', note: 'No title' }); continue; }
    try {
      const u = new URL(job.url); const key = `${u.hostname}${u.pathname}`.replace(/\/+$/, '');
      const saved = await saveJob(source, { ...job, externalId: md5(key) });
      results.push({ ...res, id: saved.id, status: saved.inserted ? 'new' : 'existing' });
    } catch (e) { results.push({ ...res, status: 'skipped', note: e.message.slice(0, 80) }); }
  }
  return { query: q, fetched: hits.size, source, results };
}
