import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import { get, stripHtml } from './http.js';

const asArray = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const md5 = (s) => crypto.createHash('md5').update(String(s)).digest('hex');

export function collectJobPostings(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    node.forEach((n) => collectJobPostings(n, acc));
    return acc;
  }
  if (asArray(node['@type']).includes('JobPosting')) acc.push(node);
  for (const v of Object.values(node)) if (v && typeof v === 'object') collectJobPostings(v, acc);
  return acc;
}

export function jobLocation(l) {
  const loc = asArray(l)[0];
  if (!loc) return null;
  const a = loc.address || {};
  return (
    [a.addressLocality, a.addressRegion, a.addressCountry?.name || a.addressCountry]
      .filter((x) => typeof x === 'string')
      .join(', ') || null
  );
}

/** Scrapes any careers page that publishes schema.org JobPosting JSON-LD, or falls back to custom CSS selectors. */
export async function scrapeWebsite(source) {
  const { data, request } = await get(source.url);
  const base = request?.res?.responseUrl || source.url;
  const $ = cheerio.load(data);
  const out = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      for (const j of collectJobPostings(JSON.parse($(el).contents().text()))) {
        const org = j.hiringOrganization || {};
        const url = j.url || j.sameAs || base;
        const salary = j.baseSalary?.value;
        out.push({
          externalId: md5(j.identifier?.value || url + j.title),
          url,
          title: j.title,
          companyName: typeof org === 'string' ? org : org.name || source.name,
          companyWebsite: org.sameAs || org.url || null,
          logo: org.logo?.url || (typeof org.logo === 'string' ? org.logo : null),
          location: jobLocation(j.jobLocation) || (j.jobLocationType === 'TELECOMMUTE' ? 'Remote' : null),
          jobType: asArray(j.employmentType).join(', ') || null,
          salary: salary
            ? `${j.baseSalary.currency || ''} ${salary.minValue ?? salary.value ?? ''}${salary.maxValue ? ' - ' + salary.maxValue : ''}`.trim()
            : null,
          description: stripHtml(j.description || ''),
          tags: [],
          postedAt: j.datePosted ? new Date(j.datePosted) : null,
        });
      }
    } catch {
      /* ignore invalid JSON-LD */
    }
  });

  const sel = source.selectors;
  if (!out.length && sel?.item && sel?.title) {
    $(sel.item).each((_, el) => {
      const c = $(el);
      const href = sel.link ? c.find(sel.link).attr('href') : c.find('a').attr('href');
      const url = href ? new URL(href, base).href : base;
      const title = c.find(sel.title).first().text().trim();
      if (!title) return;
      out.push({
        externalId: md5(url + title),
        url,
        title,
        companyName: source.name,
        location: sel.location ? c.find(sel.location).first().text().trim() : null,
        postedAt: null,
        tags: [],
      });
    });
  }
  return out;
}
