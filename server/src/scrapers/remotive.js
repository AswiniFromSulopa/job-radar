import { getJson, stripHtml } from './http.js';

export default {
  id: 'remotive',
  name: 'Remotive',
  async run() {
    const data = await getJson('https://remotive.com/api/remote-jobs');
    return (data.jobs || []).map((j) => ({
      externalId: String(j.id),
      url: j.url,
      title: j.title,
      companyName: j.company_name,
      logo: j.company_logo,
      location: j.candidate_required_location || 'Remote',
      jobType: [j.job_type, 'Remote'].filter(Boolean).join(' · ').replace('_', ' '),
      salary: j.salary || null,
      description: stripHtml(j.description),
      tags: [j.category, ...(j.tags || [])].filter(Boolean),
      postedAt: j.publication_date ? new Date(j.publication_date + 'Z') : null,
    }));
  },
};
