import * as cheerio from 'cheerio';
import { query } from '../db.js';
import { get, getJson, sleep } from '../scrapers/http.js';
import { getSettings } from './settings.js';

export function classifyTitle(title = '') {
  const t = (title || '').toLowerCase();
  if (/recruit|talent|sourcing|staffing|hiring/.test(t)) return 'recruiter';
  if (/\bhr\b|human resource|people (ops|operations|partner|and culture|&)|hrbp|\bpeople\b.*(head|lead|manager)/.test(t)) return 'hr';
  if (/\b(ceo|cto|cfo|coo|cmo|cio)\b|chief|founder|co-founder|owner|managing director|director|president|\bvp\b|vice president|head of|general manager|partner|proprietor/.test(t))
    return 'decision_maker';
  return 'other';
}

const TITLE_WORDS = /recruit|talent|\bhr\b|human resource|hiring|people|founder|ceo|cto|cfo|coo|chief|director|president|vice president|\bvp\b|head of|general manager|owner/i;
const HR_MAILBOX = /^(hr|careers?|jobs?|recruit(ment|ing|er|ers)?|talent|hiring|people|work(with)?us|join(us)?|apply)(\b|[._-]|$)/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const BAD_EMAIL = /(\.png|\.jpg|\.jpeg|\.gif|\.svg|\.webp|sentry|example\.com|wixpress|domain\.com)/i;

export async function upsertContact(c) {
  if (!c.companyId || !(c.name || c.email)) return false;
  let role = c.role && c.role !== 'other' ? c.role : classifyTitle(c.title);
  if (role === 'other' && c.email && HR_MAILBOX.test(c.email.split('@')[0])) role = 'hr';
  const { rows } = await query(
    `INSERT INTO contacts (company_id, job_id, name, title, role, email, phone, profile_url, confidence, source, email_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (company_id, (COALESCE(lower(email), lower(name)))) DO UPDATE SET
       title = COALESCE(contacts.title, EXCLUDED.title),
       name = COALESCE(contacts.name, EXCLUDED.name),
       email = COALESCE(contacts.email, EXCLUDED.email),
       phone = COALESCE(contacts.phone, EXCLUDED.phone),
       profile_url = COALESCE(contacts.profile_url, EXCLUDED.profile_url),
       email_status = COALESCE(contacts.email_status, EXCLUDED.email_status),
       job_id = COALESCE(contacts.job_id, EXCLUDED.job_id)
     RETURNING (xmax = 0) AS inserted`,
    [
      c.companyId, c.jobId || null, c.name?.trim() || null, c.title?.trim() || null, role,
      c.email?.trim().toLowerCase() || null, c.phone?.trim() || null, c.profileUrl || null,
      c.confidence ?? null, c.source, c.emailStatus || null,
    ]
  );
  return rows[0].inserted;
}

const hostOf = (u) => {
  try { return new URL(/^https?:/.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch { return null; }
};

/** Crawl a company's own website (home + careers/contact/about/team pages) for HR, recruiter and leadership contacts. */
async function crawlWebsite(website) {
  const start = /^https?:/.test(website) ? website : 'https://' + website;
  const host = hostOf(start);
  const found = [];
  const seenPages = new Set();
  const queue = [start];

  while (queue.length && seenPages.size < 6) {
    const url = queue.shift();
    if (seenPages.has(url)) continue;
    seenPages.add(url);
    let html;
    try { html = (await get(url)).data; } catch { continue; }
    const $ = cheerio.load(html);

    if (seenPages.size === 1) {
      $('a[href]').each((_, a) => {
        const href = $(a).attr('href');
        const label = `${href} ${$(a).text()}`;
        if (!/contact|career|job|about|team|leader|people|management|hiring/i.test(label)) return;
        try {
          const abs = new URL(href, url);
          if (abs.hostname.replace(/^www\./, '') === host && /^https?:/.test(abs.protocol)) queue.push(abs.href.split('#')[0]);
        } catch { /* ignore */ }
      });
    }

    // 1) schema.org Person entries
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const walk = (n) => {
          if (!n || typeof n !== 'object') return;
          if (Array.isArray(n)) return n.forEach(walk);
          if ([].concat(n['@type']).includes('Person') && n.name && n.jobTitle) {
            found.push({ name: n.name, title: n.jobTitle, email: n.email?.replace(/^mailto:/, ''), phone: n.telephone, profileUrl: n.sameAs?.[0] || n.url });
          }
          Object.values(n).forEach(walk);
        };
        walk(JSON.parse($(el).contents().text()));
      } catch { /* ignore */ }
    });

    // 2) team / leadership cards: a short block with a heading (name) and a title keyword
    $('div, li, article, section').each((_, el) => {
      const c = $(el);
      const text = c.text().replace(/\s+/g, ' ').trim();
      if (text.length > 220 || text.length < 8 || c.find('div, li, article').length > 6) return;
      const heading = c.find('h1,h2,h3,h4,h5,h6,strong,b').first().text().trim();
      if (!/^[A-Z][A-Za-z.'-]+(\s+[A-Z][A-Za-z.'-]+){1,3}$/.test(heading)) return;
      const rest = text.replace(heading, '').trim();
      const m = rest.match(/(chief [a-z ]+officer|co-?founder( (&|and) [a-z]+)?|founder|ceo|cto|cfo|coo|managing director|director[a-z ,&-]*|head of [a-z ]+|vice president[a-z ,&-]*|vp[a-z ,&-]*|president|general manager|(senior |sr\.? )?(talent acquisition|recruit(er|ment)|hr|human resources)[a-z ,&-]*)/i);
      if (!m || !TITLE_WORDS.test(m[0])) return;
      found.push({
        name: heading, title: m[0].replace(/\s+(bio|who|has|is|with)\b.*/i, '').replace(/[\s,&-]+$/, '').trim().slice(0, 60),
        email: c.find('a[href^="mailto:"]').first().attr('href')?.slice(7).split('?')[0],
        phone: c.find('a[href^="tel:"]').first().attr('href')?.slice(4),
        profileUrl: c.find('a[href*="linkedin.com/in/"]').first().attr('href'),
      });
    });

    // 3) HR/careers mailboxes published on the site (team mailboxes, not people)
    const mails = new Set();
    $('a[href^="mailto:"]').each((_, a) => mails.add($(a).attr('href').slice(7).split('?')[0].toLowerCase()));
    (html.match(EMAIL_RE) || []).forEach((e) => mails.add(e.toLowerCase()));
    for (const e of mails) {
      if (BAD_EMAIL.test(e) || !e.endsWith(host?.split('.').slice(-2).join('.') || '@')) continue;
      if (HR_MAILBOX.test(e.split('@')[0])) found.push({ name: null, title: 'HR / careers mailbox', email: e, role: 'hr' });
    }
    await sleep(500);
  }
  return found.map((f) => ({ ...f, source: 'Company website' }));
}

/** Hunter.io domain search (optional, needs a free API key). Returns named people with email/phone/position. */
async function hunterSearch(domain, apiKey) {
  const data = await getJson('https://api.hunter.io/v2/domain-search', {
    params: { domain, api_key: apiKey, limit: 10, department: 'hr,executive,management' },
  });
  return (data.data?.emails || []).map((e) => ({
    name: [e.first_name, e.last_name].filter(Boolean).join(' ') || null,
    title: e.position,
    email: e.value,
    phone: e.phone_number,
    profileUrl: e.linkedin ? (e.linkedin.startsWith('http') ? e.linkedin : `https://www.linkedin.com/in/${e.linkedin}`) : null,
    confidence: e.confidence,
    source: 'Hunter.io',
  }));
}

/** Find HR / recruiter / decision-maker contacts for one company. */
export async function findContacts(companyId, { jobId = null, userId = null, paid = false } = {}) {
  const company = (await query('SELECT * FROM companies WHERE id = $1', [companyId])).rows[0];
  if (!company) throw new Error('Company not found');
  const result = { website: 0, hunter: 0, rocketreach: 0, notes: [] };
  if (!company.website) {
    result.notes.push('No website on file – add the company website to search its site and Hunter.io.');
  }
  if (company.website) try {
    for (const c of await crawlWebsite(company.website)) if (await upsertContact({ ...c, companyId })) result.website++;
  } catch (e) {
    result.notes.push(`Website crawl failed: ${e.message}`);
  }
  const { hunterApiKey } = await getSettings();
  if (company.website && hunterApiKey) {
    try {
      for (const c of await hunterSearch(hostOf(company.website), hunterApiKey)) if (await upsertContact({ ...c, companyId })) result.hunter++;
    } catch (e) {
      result.notes.push(`Hunter.io: ${e.response?.status === 429 || e.response?.status === 403 ? 'monthly quota reached or key not allowed' : e.message}`);
    }
  } else if (company.website) {
    result.notes.push('Hunter.io key not set (Settings) – named decision makers with email/phone need it.');
  }
  // Waterfall step 3: RocketReach spends credits, so only when a person clicked (paid) and the free sources found no email.
  if (paid && (await getSettings()).rocketreachApiKey) {
    const has = (await query(`SELECT count(*)::int n FROM contacts WHERE company_id = $1 AND email IS NOT NULL AND role IN ('recruiter','hr','decision_maker')`, [companyId])).rows[0].n;
    if (has) result.notes.push('Skipped RocketReach: free sources already found a named contact with an email.');
    else {
      try {
        const { rocketreachFind } = await import('../providers/rocketreach.js');
        const r = await rocketreachFind(company, { jobId, userId });
        result.rocketreach = r.saved;
        result.notes.push(...r.notes, `RocketReach: ${r.saved} contact(s), ${r.revealed} lookup credit(s) used.`);
      } catch (e) { result.notes.push(e.message); }
    }
  }
  return result;
}

/** Crawl websites of recently seen companies that have no contacts yet (free, no quota). */
export async function autoFindContacts(limit = 15) {
  const { rows } = await query(
    `SELECT c.id FROM companies c
     WHERE c.website IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contacts x WHERE x.company_id = c.id)
       AND EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = c.id AND COALESCE(j.posted_at, j.first_seen_at) > now() - interval '48 hours')
     ORDER BY c.id DESC LIMIT $1`,
    [limit]
  );
  let n = 0;
  for (const r of rows) {
    try { const x = await findContacts(r.id); n += x.website; } catch { /* continue */ }
  }
  return n;
}
