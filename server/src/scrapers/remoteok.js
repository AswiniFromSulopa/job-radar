import { getJson, stripHtml } from './http.js';

export default {
  id: 'remoteok',
  name: 'RemoteOK',
  async run() {
    const data = await getJson('https://remoteok.com/api');
    return data
      .filter((j) => j.id && j.position)
      .map((j) => ({
        externalId: String(j.id),
        url: j.url || j.apply_url,
        title: j.position,
        companyName: j.company,
        logo: j.company_logo || j.logo,
        location: j.location || 'Remote',
        jobType: 'Remote',
        salary: j.salary_min ? `$${j.salary_min} - $${j.salary_max}` : null,
        description: stripHtml(j.description),
        tags: j.tags || [],
        postedAt: j.epoch ? new Date(j.epoch * 1000) : j.date ? new Date(j.date) : null,
      }));
  },
};
