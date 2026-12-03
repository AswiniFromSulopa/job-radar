import axios from 'axios';

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function get(url, opts = {}) {
  const res = await axios.get(url, {
    timeout: 20000,
    maxRedirects: 5,
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', ...(opts.headers || {}) },
    params: opts.params,
    responseType: opts.responseType || 'text',
    transformResponse: opts.json ? undefined : (d) => d,
  });
  return res;
}

export async function getJson(url, opts = {}) {
  const res = await axios.get(url, {
    timeout: 20000,
    headers: { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) },
    params: opts.params,
  });
  return res.data;
}

const decode = (s) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

// Some feeds double-encode their HTML, so decode first and strip tags until none remain.
export const stripHtml = (input = '') => {
  let html = input || '';
  for (let i = 0; i < 2 && /&lt;\/?[a-z]/i.test(html); i++) html = decode(html);
  return stripTags(html);
};

const stripTags = (html = '') =>
  html
    .replace(/<(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();

/** Does the job match any of the configured keywords? (empty list = match all) */
export function matchesKeywords(job, keywords) {
  if (!keywords?.length) return true;
  const hay = `${job.title} ${(job.tags || []).join(' ')} ${(job.description || '').slice(0, 600)}`.toLowerCase();
  return keywords.some((k) =>
    k
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((w) => hay.includes(w))
  );
}
