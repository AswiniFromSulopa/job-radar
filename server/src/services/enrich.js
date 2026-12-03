import * as cheerio from 'cheerio';
import { query } from '../db.js';
import { get, sleep } from '../scrapers/http.js';

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const JUNK_EMAIL = /(\.png|\.jpg|\.jpeg|\.gif|\.svg|\.webp|sentry|example\.com|wixpress|domain\.com)/i;

const uniq = (a) => [...new Set(a.filter(Boolean))];

function fromJsonLd($) {
  const out = {};
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const raw = JSON.parse($(el).contents().text());
      const items = Array.isArray(raw) ? raw : raw['@graph'] || [raw];
      for (const it of items) {
        if (!String(it['@type']).match(/Organization|Corporation|LocalBusiness/)) continue;
        out.description ||= it.description;
        out.website ||= it.url || it.sameAs?.[0];
        out.logo ||= typeof it.logo === 'string' ? it.logo : it.logo?.url;
        const emp = it.numberOfEmployees;
        out.size ||= emp?.value ? String(emp.value) : emp?.minValue ? `${emp.minValue}-${emp.maxValue}` : null;
        const a = it.address;
        out.hq ||= a ? [a.addressLocality, a.addressRegion, a.addressCountry].filter(Boolean).join(', ') : null;
        out.industry ||= it.industry;
      }
    } catch {
      /* ignore */
    }
  });
  return out;
}

async function enrichFromLinkedIn(url) {
  const { data } = await get(url);
  const $ = cheerio.load(data);
  const ld = fromJsonLd($);
  return {
    ...ld,
    description: ld.description || $('meta[property="og:description"]').attr('content'),
    logo: ld.logo || $('meta[property="og:image"]').attr('content'),
    linkedin: url,
  };
}

async function enrichFromWebsite(url) {
  const { data, request } = await get(url);
  const $ = cheerio.load(data);
  const ld = fromJsonLd($);
  const base = request?.res?.responseUrl || url;
  const emails = [];
  const phones = [];
  const socials = {};
  $('a[href]').each((_, el) => {
    const h = $(el).attr('href') || '';
    if (h.startsWith('mailto:')) emails.push(h.slice(7).split('?')[0].toLowerCase());
    else if (h.startsWith('tel:')) phones.push(h.slice(4).trim());
    else if (/linkedin\.com\/(company|school)\//.test(h)) socials.linkedin ||= h.split('?')[0];
    else if (/(twitter|x)\.com\/[^/]+/.test(h) && !/intent|share/.test(h)) socials.twitter ||= h.split('?')[0];
    else if (/facebook\.com\/[^/]+/.test(h) && !/sharer/.test(h)) socials.facebook ||= h.split('?')[0];
    else if (/instagram\.com\/[^/]+/.test(h)) socials.instagram ||= h.split('?')[0];
  });
  emails.push(...(data.match(EMAIL_RE) || []).map((e) => e.toLowerCase()));
  const icon = $('link[rel~="icon"]').attr('href');
  return {
    ...ld,
    description: ld.description || $('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content'),
    logo: ld.logo || $('meta[property="og:image"]').attr('content') || (icon ? new URL(icon, base).href : null),
    emails: uniq(emails).filter((e) => !JUNK_EMAIL.test(e)).slice(0, 8),
    phones: uniq(phones).slice(0, 4),
    socials,
    linkedin: socials.linkedin,
  };
}

/** Best-effort company enrichment. Failures never abort a run. */
export async function enrichCompanies(limit = 30, log = () => {}) {
  const { rows } = await query(
    `SELECT * FROM companies
     WHERE (enriched_at IS NULL OR enriched_at < now() - interval '14 days')
       AND (website IS NOT NULL OR linkedin_url IS NOT NULL)
     ORDER BY enriched_at NULLS FIRST, id DESC LIMIT $1`,
    [limit]
  );
  let done = 0;
  for (const c of rows) {
    const merged = {};
    const tryStep = async (fn, arg) => {
      try {
        Object.entries(await fn(arg)).forEach(([k, v]) => v && (merged[k] ||= v));
      } catch (e) {
        log(`enrich ${c.name}: ${e.message}`);
      }
    };
    if (c.linkedin_url) await tryStep(enrichFromLinkedIn, c.linkedin_url);
    const site = c.website || merged.website;
    if (site) await tryStep(enrichFromWebsite, /^https?:/.test(site) ? site : 'https://' + site);

    await query(
      `UPDATE companies SET
         website = COALESCE(website, $2), linkedin_url = COALESCE(linkedin_url, $3),
         logo_url = COALESCE(logo_url, $4), description = COALESCE($5, description),
         industry = COALESCE($6, industry), size = COALESCE($7, size), headquarters = COALESCE($8, headquarters),
         emails = $9, phones = $10, socials = $11, enriched_at = now()
       WHERE id = $1`,
      [
        c.id, merged.website || null, merged.linkedin || null, merged.logo || null,
        merged.description?.slice(0, 1500) || null, merged.industry || null, merged.size || null, merged.hq || null,
        merged.emails || c.emails || [], merged.phones || c.phones || [],
        JSON.stringify({ ...(c.socials || {}), ...(merged.socials || {}) }),
      ]
    );
    done++;
    await sleep(600);
  }
  return done;
}
