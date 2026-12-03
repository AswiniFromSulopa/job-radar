import { query } from '../db.js';
import { BUILTIN } from '../scrapers/index.js';
import { scrapeWebsite } from '../scrapers/website.js';
import { matchesKeywords } from '../scrapers/http.js';
import { isIndia } from './india.js';
import { getSettings } from './settings.js';
import { enrichCompanies } from './enrich.js';
import { upsertContact, autoFindContacts } from './contacts.js';

// Feeds that return everything and must be filtered locally; search-based sources are already keyword-filtered.
const FEEDS = new Set(['remoteok', 'remotive', 'arbeitnow']);

let current = null; // { runId, startedAt, progress: {source: status} }

export const getCurrent = () => current;

const keyOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export async function upsertCompanyByName(name, website = null, linkedin = null, logo = null) {
  name = (name || '').trim();
  if (!name) return null;
  const { rows } = await query(
    `INSERT INTO companies (name, name_key, website, linkedin_url, logo_url)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (name_key) DO UPDATE SET
       website = COALESCE(companies.website, EXCLUDED.website),
       linkedin_url = COALESCE(companies.linkedin_url, EXCLUDED.linkedin_url),
       logo_url = COALESCE(companies.logo_url, EXCLUDED.logo_url)
     RETURNING id`,
    [name, keyOf(name), website, linkedin, logo]
  );
  return rows[0].id;
}

/** Fill company profile fields without overwriting data we already have. */
export async function updateCompanyDetails(id, d) {
  const filled = !!(d.description || d.website || d.industry);
  await query(
    `UPDATE companies SET
       website = COALESCE(website, $2), linkedin_url = COALESCE(linkedin_url, $3), headquarters = COALESCE(headquarters, $4),
       size = COALESCE(size, $5), industry = COALESCE(industry, $6), description = COALESCE(description, $7),
       phones = CASE WHEN $8::text IS NOT NULL AND NOT ($8 = ANY(COALESCE(phones, '{}'))) THEN array_append(COALESCE(phones, '{}'), $8) ELSE phones END,
       enriched_at = CASE WHEN $9 THEN COALESCE(enriched_at, now()) ELSE enriched_at END
     WHERE id = $1`,
    [id, d.website || null, d.linkedin || null, d.headquarters || null, d.size || null, d.industry || null,
      d.description?.slice(0, 1500) || null, d.phone || null, filled]
  );
}

const upsertCompany = (job) => upsertCompanyByName(job.companyName, job.companyWebsite || null, job.companyLinkedin || null, job.logo || null);

export async function saveJob(source, job) {
  const companyId = await upsertCompany(job);
  const p = job.poster || {};
  const { rows } = await query(
    `INSERT INTO jobs (source, external_id, url, title, company_id, company_name, location, job_type, experience,
                       salary, description, tags, posted_at, poster_name, poster_title, poster_profile_url, poster_email)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     ON CONFLICT (source, external_id) DO UPDATE SET
       description = COALESCE(EXCLUDED.description, jobs.description),
       poster_name = COALESCE(EXCLUDED.poster_name, jobs.poster_name),
       poster_title = COALESCE(EXCLUDED.poster_title, jobs.poster_title),
       poster_profile_url = COALESCE(EXCLUDED.poster_profile_url, jobs.poster_profile_url)
     RETURNING id, (xmax = 0) AS inserted`,
    [
      source, job.externalId, job.url, job.title, companyId, job.companyName || null, job.location || null,
      job.jobType || null, job.experience || null, job.salary || null, job.description || null, job.tags || [],
      job.postedAt && !isNaN(job.postedAt) ? job.postedAt : null,
      p.name || null, p.title || null, p.profileUrl || null, p.email || null,
    ]
  );
  if (companyId && (p.name || p.email)) {
    await upsertContact({
      companyId, jobId: rows[0].id, name: p.name, title: p.title, email: p.email, phone: p.phone,
      profileUrl: p.profileUrl, role: p.name || p.email ? 'recruiter' : 'other', source: source.startsWith('upload') ? 'Upload' : `Job post (${source})`,
    });
  }
  return { id: rows[0].id, inserted: rows[0].inserted, companyId };
}

/** Runs every enabled source once, stores jobs from the last `maxAgeHours`, then enriches new companies. */
export async function runScrape(trigger = 'manual') {
  if (current) throw new Error('A scrape run is already in progress');
  const settings = await getSettings();
  const { rows } = await query(`INSERT INTO scrape_runs (trigger) VALUES ($1) RETURNING id, started_at`, [trigger]);
  const runId = rows[0].id;
  current = { runId, startedAt: rows[0].started_at, progress: {} };

  const details = {};
  let totalFound = 0;
  let totalNew = 0;

  try {
    const custom = (await query('SELECT * FROM custom_sources WHERE enabled')).rows;
    const tasks = [
      ...BUILTIN.filter((s) => settings.sources[s.id]).map((s) => ({ id: s.id, label: s.name, run: () => s.run(settings) })),
      ...custom.map((c) => ({ id: `site:${c.id}`, label: c.name, run: () => scrapeWebsite(c), source: `website:${c.name}` })),
    ];
    const cutoff = Date.now() - settings.maxAgeHours * 3600 * 1000;

    for (const t of tasks) {
      current.progress[t.id] = 'running';
      const started = Date.now();
      try {
        const all = await t.run();
        // Naukri and in.indeed.com are India-only sites; every other source must show an Indian location.
        const needsIndiaCheck = settings.indiaOnly && !['naukri', 'indeed'].includes(t.id);
        const recent = all.filter(
          (j) => j.title && j.url && (!needsIndiaCheck || isIndia(j.location)) &&(!j.postedAt || isNaN(j.postedAt) || j.postedAt.getTime() >= cutoff) && matchesKeywords(j, FEEDS.has(t.id) ? settings.keywords : [])
        );
        let fresh = 0;
        for (const j of recent) if ((await saveJob(t.source || t.id, j)).inserted) fresh++;
        details[t.id] = { label: t.label, status: 'ok', fetched: all.length, kept: recent.length, new: fresh, ms: Date.now() - started };
        totalFound += recent.length;
        totalNew += fresh;
        current.progress[t.id] = 'ok';
      } catch (e) {
        const status = e.response?.status;
        details[t.id] = {
          label: t.label, status: 'error', ms: Date.now() - started,
          error: status ? `HTTP ${status} – blocked or rate-limited by the site` : e.message,
        };
        current.progress[t.id] = 'error';
      }
    }

    current.progress.enrichment = 'running';
    try {
      details.enrichment = { enriched: await enrichCompanies(40) };
    } catch (e) {
      details.enrichment = { error: e.message };
    }

    current.progress.contacts = 'running';
    try {
      details.contacts = { found: await autoFindContacts(15) };
    } catch (e) {
      details.contacts = { error: e.message };
    }

    const anyOk = Object.values(details).some((d) => d.status === 'ok');
    await query(
      `UPDATE scrape_runs SET status=$2, finished_at=now(), total_found=$3, total_new=$4, details=$5 WHERE id=$1`,
      [runId, anyOk ? 'completed' : 'failed', totalFound, totalNew, JSON.stringify(details)]
    );
  } catch (e) {
    await query(`UPDATE scrape_runs SET status='failed', finished_at=now(), details=$2 WHERE id=$1`, [runId, JSON.stringify({ error: e.message })]);
    throw e;
  } finally {
    current = null;
  }
  return { runId, totalFound, totalNew, details };
}
