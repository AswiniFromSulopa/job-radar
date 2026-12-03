import * as cheerio from 'cheerio';
import { get, sleep } from './http.js';

export default {
  id: 'indeed',
  name: 'Indeed',
  async run(settings) {
    const out = [];
    const seen = new Set();
    const days = Math.max(1, Math.ceil((settings.maxAgeHours || 24) / 24));
    for (const q of settings.keywords) {
      for (const l of settings.locations.length ? settings.locations : ['']) {
        for (let page = 0; page < (settings.maxPages || 2); page++) {
          const { data } = await get('https://in.indeed.com/jobs', {
            params: { q, l, fromage: days, sort: 'date', start: page * 10 },
          });
          const $ = cheerio.load(data);
          const cards = $('.job_seen_beacon, div.cardOutline');
          if (!cards.length) {
            if (/captcha|verify you are human|blocked/i.test(data)) throw new Error('Indeed served a bot-check page');
            break;
          }
          cards.each((_, el) => {
            const c = $(el);
            const a = c.find('h2.jobTitle a').first();
            const id = a.attr('data-jk') || (a.attr('href') || '').match(/jk=([a-z0-9]+)/)?.[1];
            if (!id || seen.has(id)) return;
            seen.add(id);
            out.push({
              externalId: id,
              url: `https://in.indeed.com/viewjob?jk=${id}`,
              title: a.text().trim(),
              companyName: c.find('[data-testid="company-name"]').text().trim(),
              location: c.find('[data-testid="text-location"]').text().trim(),
              salary: c.find('[data-testid="attribute_snippet_testid"]').first().text().trim() || null,
              description: c.find('.underShelfFooter, .job-snippet').text().trim() || null,
              postedAt: null, // Indeed only shows relative age; treated as first-seen
              tags: [],
            });
          });
          await sleep(1500);
        }
      }
    }
    return out;
  },
};
