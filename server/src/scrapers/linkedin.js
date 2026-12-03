import * as cheerio from 'cheerio';
import { get, sleep, stripHtml } from './http.js';

const SEARCH = 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search';
const DETAIL = 'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/';

async function fetchDetail(id) {
  const { data } = await get(DETAIL + id);
  const $ = cheerio.load(data);
  const criteria = {};
  $('.description__job-criteria-item').each((_, el) => {
    criteria[$(el).find('h3').text().trim()] = $(el).find('span').text().trim();
  });
  const hirer = $('.hirer-card__hirer-information').first();
  const hirerLink = hirer.find('a').attr('href') || $('.hirer-card__container a').attr('href');
  return {
    description: stripHtml($('.show-more-less-html__markup').html() || ''),
    jobType: criteria['Employment type'],
    experience: criteria['Seniority level'],
    tags: [criteria['Job function'], ...(criteria['Industries'] || '').split(',')]
      .map((s) => s?.trim())
      .filter(Boolean),
    poster: hirer.length
      ? {
          name: hirer.find('.base-main-card__title').text().trim() || null,
          title: hirer.find('.base-main-card__subtitle').text().trim() || null,
          profileUrl: hirerLink ? hirerLink.split('?')[0] : null,
        }
      : null,
  };
}

export default {
  id: 'linkedin',
  name: 'LinkedIn',
  async run(settings) {
    const out = [];
    const seen = new Set();
    const tpr = `r${(settings.maxAgeHours || 24) * 3600}`;
    for (const keywords of settings.keywords.length ? settings.keywords : ['']) {
      for (const location of settings.locations.length ? settings.locations : ['']) {
        for (let page = 0; page < (settings.maxPages || 2); page++) {
          const { data } = await get(SEARCH, {
            params: { keywords, location, f_TPR: tpr, start: page * 25, sortBy: 'DD' },
          });
          const $ = cheerio.load(data);
          const cards = $('li');
          if (!cards.length) break;
          cards.each((_, el) => {
            const c = $(el);
            const urn = c.find('[data-entity-urn]').attr('data-entity-urn') || c.attr('data-entity-urn') || '';
            const id = urn.split(':').pop();
            const title = c.find('.base-search-card__title').text().trim();
            if (!id || !title || seen.has(id)) return;
            seen.add(id);
            const companyLink = c.find('.base-search-card__subtitle a').attr('href');
            const dt = c.find('time').attr('datetime');
            out.push({
              externalId: id,
              url: (c.find('a.base-card__full-link').attr('href') || `https://www.linkedin.com/jobs/view/${id}`).split('?')[0],
              title,
              companyName: c.find('.base-search-card__subtitle').text().trim(),
              companyLinkedin: companyLink ? companyLink.split('?')[0] : null,
              logo: c.find('img').attr('data-delayed-url') || null,
              location: c.find('.job-search-card__location').text().trim(),
              postedAt: dt ? new Date(dt) : null,
              tags: [],
            });
          });
          await sleep(1200);
        }
      }
    }
    // Detail pages are fetched for a limited number of jobs to stay polite.
    for (const job of out.slice(0, 40)) {
      try {
        const d = await fetchDetail(job.externalId);
        Object.assign(job, Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
      } catch {
        /* detail is best-effort */
      }
      await sleep(900);
    }
    return out;
  },
};
