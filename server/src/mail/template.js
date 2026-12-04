// {{variable}} and {{variable|fallback}} substitution, shared by preview, test sends and the worker.
export function normalizeKey(k) {
  const parts = k.trim().replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  return parts.map((p, i) => (i === 0 ? p.toLowerCase() : p[0].toUpperCase() + p.slice(1).toLowerCase())).join('');
}

const TITLES = /^(dr|mr|mrs|ms|miss|mx|prof|professor|sir|er|ca|cs|eng|engr|shri|smt)\.?$/i;
export function firstNameOf(full = '') {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  while (parts.length > 1 && TITLES.test(parts[0])) parts.shift();
  return (parts[0] ?? '').replace(/[,;]+$/, '');
}

const ROLE = { recruiter: 'Recruiter', hr: 'HR', decision_maker: 'Decision maker', other: '' };

// Everything a template can use. `r` is one row from the recipient query.
export function contactVars(r) {
  return {
    name: r.name || '',
    firstName: firstNameOf(r.name || ''),
    email: r.email || '',
    phone: r.phone || '',
    title: r.title || '',
    role: ROLE[r.role] ?? '',
    company: r.company || '',
    website: r.website || '',
    jobTitle: r.job_title || '',
    jobLink: r.job_url && r.job_url !== '#' ? r.job_url : '',
    jobLocation: r.job_location || '',
    jobCount: r.job_count ? String(r.job_count) : '',
    unsubscribeUrl: r.unsubscribe_url || '',
  };
}

export const VARIABLES = [
  ['firstName', 'First name'], ['name', 'Full name'], ['company', 'Company'], ['title', "Contact's job title"],
  ['role', 'Recruiter / HR / Decision maker'], ['jobTitle', 'Latest job they are hiring for'], ['jobLink', 'Link to that job'],
  ['jobLocation', 'Job location'], ['jobCount', 'Number of open jobs'], ['website', 'Company website'],
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function render(tpl, vars, html = false) {
  return tpl.replace(/\{\{\s*([\w.]+)\s*(?:\|([^}]*))?\}\}/g, (_m, key, fb) => {
    const v = vars[key] ?? vars[normalizeKey(key)];
    const out = v && String(v).trim() ? String(v) : (fb ?? '').trim();
    return html && key !== 'unsubscribeUrl' ? esc(out) : out;
  });
}

// Body + the unsubscribe footer every cold email needs (skipped if the template already places {{unsubscribeUrl}}).
export function composeHtml(bodyHtml, vars) {
  let body = render(bodyHtml, vars, true);
  if (vars.unsubscribeUrl && !/\{\{\s*unsubscribeUrl/.test(bodyHtml)) {
    body += `<p style="margin-top:24px;font-size:12px;color:#888">Not relevant to you? <a href="${vars.unsubscribeUrl}">Unsubscribe</a> and we won't email you again.</p>`;
  }
  return body;
}

export function htmlToText(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
