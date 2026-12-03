async function req(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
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
  findContacts: (id) => req(`/companies/${id}/find-contacts`, { method: 'POST' }),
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
  if (source?.startsWith('website:')) return { label: source.slice(8), color: '#7c3aed', site: true };
  return SOURCE_META[source] || { label: source, color: '#64748b' };
}
