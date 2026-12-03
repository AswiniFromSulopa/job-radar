import { getJson, sleep, stripHtml } from './http.js';

const slug = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');

export default {
  id: 'naukri',
  name: 'Naukri',
  async run(settings) {
    const out = [];
    const seen = new Set();
    for (const keyword of settings.keywords) {
      for (const location of settings.locations.length ? settings.locations : ['']) {
        for (let pageNo = 1; pageNo <= (settings.maxPages || 2); pageNo++) {
          const seoKey = `${slug(keyword)}-jobs${location ? '-in-' + slug(location) : ''}`;
          const data = await getJson('https://www.naukri.com/jobapi/v3/search', {
            params: {
              noOfResults: 20,
              urlType: 'search_by_keyword',
              searchType: 'adv',
              keyword,
              location,
              pageNo,
              jobAge: Math.max(1, Math.ceil((settings.maxAgeHours || 24) / 24)),
              k: keyword,
              l: location,
              seoKey,
              src: 'jobsearchDesk',
              sort: 'f',
            },
            headers: { appid: '109', systemid: '109', clientid: 'd3skt0p', Referer: 'https://www.naukri.com/' },
          });
          const list = data.jobDetails || [];
          if (!list.length) break;
          for (const j of list) {
            const id = String(j.jobId);
            if (seen.has(id)) continue;
            seen.add(id);
            const ph = Object.fromEntries((j.placeholders || []).map((p) => [p.type, p.label]));
            out.push({
              externalId: id,
              url: j.jdURL ? new URL(j.jdURL, 'https://www.naukri.com').href : `https://www.naukri.com/job-listings-${id}`,
              title: j.title,
              companyName: j.companyName,
              logo: j.logoPathV3 || j.logoPath || null,
              location: ph.location || null,
              experience: ph.experience || null,
              salary: ph.salary && !/not disclosed/i.test(ph.salary) ? ph.salary : null,
              description: stripHtml(j.jobDescription || ''),
              tags: (j.tagsAndSkills || '').split(',').map((s) => s.trim()).filter(Boolean),
              postedAt: j.createdDate ? new Date(Number(j.createdDate)) : null,
              poster: j.recruiterName ? { name: j.recruiterName } : null,
            });
          }
          await sleep(1200);
        }
      }
    }
    return out;
  },
};
