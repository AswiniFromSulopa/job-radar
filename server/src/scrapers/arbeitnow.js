import { getJson, stripHtml } from './http.js';

export default {
  id: 'arbeitnow',
  name: 'Arbeitnow',
  async run(settings) {
    const out = [];
    for (let page = 1; page <= (settings.maxPages || 2); page++) {
      const data = await getJson('https://www.arbeitnow.com/api/job-board-api', { params: { page } });
      for (const j of data.data || []) {
        out.push({
          externalId: j.slug,
          url: j.url,
          title: j.title,
          companyName: j.company_name,
          location: j.location,
          jobType: [...(j.job_types || []), j.remote ? 'Remote' : null].filter(Boolean).join(' · ') || null,
          description: stripHtml(j.description),
          tags: j.tags || [],
          postedAt: j.created_at ? new Date(j.created_at * 1000) : null,
        });
      }
    }
    return out;
  },
};
