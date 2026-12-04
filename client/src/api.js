async function req(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  // A session that expired (or was ended by an admin) sends the user back to the sign-in screen.
  if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('jr-unauthorized'));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const qs = (o) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

export const api = {
  jobs: (p) => req('/jobs?' + qs(p)),
  job: (id) => req(`/jobs/${id}`),
  stats: () => req('/stats'),
  companies: (p) => req('/companies?' + qs(p)),
  company: (id) => req(`/companies/${id}`),
  contacts: (p) => req('/contacts?' + qs(p)),
  findContacts: (id, body) => req(`/companies/${id}/find-contacts`, { method: 'POST', body }),
  leadSummary: () => req('/leads/summary'),
  scoreLeads: (ids) => req('/leads/score', { method: 'POST', body: { ids } }),
  aiScoreLeads: (ids) => req('/leads/ai', { method: 'POST', body: { ids } }),
  setLead: (id, status) => req(`/leads/job/${id}`, { method: 'PUT', body: { status } }),
  leadModels: () => req('/leads/models'),
  providerStatus: () => req('/providers/status'),
  signalhireReveal: (body) => req('/providers/signalhire/reveal', { method: 'POST', body }),
  providerRequest: (id) => req(`/providers/requests/${id}`),
  setWebsite: (id, website) => req(`/companies/${id}`, { method: 'PATCH', body: { website } }),
  importFile: async (file, type) => {
    const fd = new FormData();
    fd.append('type', type);
    fd.append('file', file);
    const res = await fetch('/api/import', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data;
  },
  // ---- auth & users ----
  authStatus: () => req('/auth/status'),
  me: () => req('/auth/me'),
  login: (body) => req('/auth/login', { method: 'POST', body }),
  setup: (body) => req('/auth/setup', { method: 'POST', body }),
  logout: () => req('/auth/logout', { method: 'POST' }),
  changePassword: (body) => req('/auth/password', { method: 'POST', body }),
  users: () => req('/users'),
  addUser: (body) => req('/users', { method: 'POST', body }),
  updateUser: (id, body) => req(`/users/${id}`, { method: 'PATCH', body }),
  jobSearch: (body) => req('/job-search', { method: 'POST', body }),
  // ---- candidates ----
  candConfig: () => req('/candidates/config'),
  jobCandidates: (jobId) => req(`/candidates/for-job/${jobId}`),
  findCandidates: (jobId, strict = true) => req(`/candidates/for-job/${jobId}/find`, { method: 'POST', body: { strict } }),
  candidates: (p) => req('/candidates?' + qs(p)),
  updateCandidate: (id, body) => req(`/candidates/${id}`, { method: 'PATCH', body }),
  deleteCandidate: (id) => req(`/candidates/${id}`, { method: 'DELETE' }),
  // ---- mail ----
  mailConfig: () => req('/mail/config'),
  accounts: () => req('/mail/accounts'),
  addAccount: (body) => req('/mail/accounts', { method: 'POST', body }),
  updateAccount: (id, body) => req(`/mail/accounts/${id}`, { method: 'PATCH', body }),
  testAccount: (id) => req(`/mail/accounts/${id}/test`, { method: 'POST' }),
  refreshAliases: (id) => req(`/mail/accounts/${id}/aliases`, { method: 'POST' }),
  deleteAccount: (id) => req(`/mail/accounts/${id}`, { method: 'DELETE' }),
  templates: () => req('/mail/templates'),
  saveTemplate: (t) => (t.id ? req(`/mail/templates/${t.id}`, { method: 'PUT', body: t }) : req('/mail/templates', { method: 'POST', body: t })),
  deleteTemplate: (id) => req(`/mail/templates/${id}`, { method: 'DELETE' }),
  uploadAttachment: async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/mail/attachments', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data;
  },
  deleteAttachment: (id) => req(`/mail/attachments/${id}`, { method: 'DELETE' }).catch(() => {}),
  recipients: (body) => req('/mail/recipients', { method: 'POST', body }),
  preview: (body) => req('/mail/preview', { method: 'POST', body }),
  sendTest: (body) => req('/mail/send-test', { method: 'POST', body }),
  sendCampaign: (body) => req('/mail/campaigns', { method: 'POST', body }),
  campaigns: () => req('/mail/campaigns'),
  campaign: (id, p = {}) => req(`/mail/campaigns/${id}?` + qs(p)),
  campaignAction: (id, action, extra = {}) => req(`/mail/campaigns/${id}/action`, { method: 'POST', body: { action, ...extra } }),
  deleteCampaign: (id) => req(`/mail/campaigns/${id}`, { method: 'DELETE' }),
  runs: () => req('/runs'),
  startRun: () => req('/runs', { method: 'POST' }),
  settings: () => req('/settings'),
  saveSettings: (body) => req('/settings', { method: 'PUT', body }),
  sources: () => req('/sources'),
  addSource: (body) => req('/sources', { method: 'POST', body }),
  toggleSource: (id, enabled) => req(`/sources/${id}`, { method: 'PATCH', body: { enabled } }),
  deleteSource: (id) => req(`/sources/${id}`, { method: 'DELETE' }),
};

export function timeAgo(date) {
  if (!date) return '—';
  const s = (Date.now() - new Date(date).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const SOURCE_META = {
  linkedin: { label: 'LinkedIn', color: '#0a66c2' },
  naukri: { label: 'Naukri', color: '#2a63f6' },
  indeed: { label: 'Indeed', color: '#2557a7' },
  remoteok: { label: 'RemoteOK', color: '#e5484d' },
  remotive: { label: 'Remotive', color: '#0d9488' },
  arbeitnow: { label: 'Arbeitnow', color: '#d97706' },
  upload: { label: 'Upload', color: '#0891b2' },
};

export function sourceInfo(source) {
  if (source?.startsWith('upload')) return { label: source.includes(':') ? `Upload · ${source.split(':')[1]}` : 'Upload', color: '#0891b2' };
  if (source?.startsWith('search:')) return { label: `Search · ${source.slice(7)}`, color: '#0d9488' };
  if (source?.startsWith('website:')) return { label: source.slice(8), color: '#7c3aed', site: true };
  return SOURCE_META[source] || { label: source, color: '#64748b' };
}
