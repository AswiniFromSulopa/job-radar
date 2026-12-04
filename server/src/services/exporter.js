import ExcelJS from 'exceljs';
import { query } from '../db.js';

const SOURCE_LABELS = {
  linkedin: 'LinkedIn', naukri: 'Naukri', indeed: 'Indeed', remoteok: 'RemoteOK',
  remotive: 'Remotive', arbeitnow: 'Arbeitnow', upload: 'Upload',
};
const ROLE_LABELS = { recruiter: 'Recruiter', hr: 'HR', decision_maker: 'Decision maker', other: 'Contact' };

export function sourceLabel(s = '') {
  if (s.startsWith('upload:')) return `Upload · ${s.slice(7)}`;
  if (s.startsWith('website:')) return s.slice(8);
  return SOURCE_LABELS[s] || s;
}

const clip = (v, n = 32000) => (typeof v === 'string' && v.length > n ? v.slice(0, n) : v);
const link = (url) => (url && /^https?:/i.test(url) ? { text: url, hyperlink: url } : url || null);
const mail = (e) => (e ? { text: e, hyperlink: `mailto:${e}` } : null);

function addSheet(wb, name, columns, rows, { wrap = [] } = {}) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.style }));
  rows.forEach((r) => ws.addRow(r));
  const head = ws.getRow(1);
  head.height = 24;
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Calibri', size: 11 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
    c.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });
  ws.eachRow((row, n) => {
    if (n === 1) return;
    row.alignment = { vertical: 'top' };
    row.eachCell((c) => {
      if (c.value && typeof c.value === 'object' && c.value.hyperlink) c.font = { color: { argb: 'FF0563C1' }, underline: true };
    });
    wrap.forEach((k) => (row.getCell(k).alignment = { vertical: 'top', wrapText: true }));
    if (n % 2 === 0) row.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8FC' } }));
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

export async function buildWorkbook() {
  const jobs = (await query(
    `SELECT j.*, COALESCE(j.posted_at, j.first_seen_at) AS posted_eff,
            c.website, c.industry,
            (SELECT string_agg(COALESCE(x.name, x.email) || ' (' || COALESCE(x.title, x.role) || ')', '; ' ORDER BY x.id)
               FROM contacts x WHERE x.company_id = j.company_id AND x.role IN ('recruiter','hr')) AS company_hr,
            (SELECT string_agg(COALESCE(x.name, x.email) || ' (' || COALESCE(x.title, x.role) || ')', '; ' ORDER BY x.id)
               FROM contacts x WHERE x.company_id = j.company_id AND x.role = 'decision_maker') AS company_dm
     FROM jobs j LEFT JOIN companies c ON c.id = j.company_id
     ORDER BY COALESCE(j.posted_at, j.first_seen_at) DESC, j.id DESC`
  )).rows;
  const companies = (await query(
    `SELECT c.*, (SELECT count(*) FROM jobs j WHERE j.company_id = c.id)::int AS job_count,
            (SELECT count(*) FROM contacts x WHERE x.company_id = c.id)::int AS contact_count
     FROM companies c ORDER BY job_count DESC, c.name`
  )).rows;
  const contacts = (await query(
    `SELECT x.*, c.name AS company_name, c.website FROM contacts x JOIN companies c ON c.id = x.company_id
     ORDER BY c.name, CASE x.role WHEN 'recruiter' THEN 0 WHEN 'hr' THEN 1 WHEN 'decision_maker' THEN 2 ELSE 3 END, x.id`
  )).rows;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'JobRadar';
  wb.created = new Date();

  const bySource = {};
  jobs.forEach((j) => (bySource[sourceLabel(j.source)] = (bySource[sourceLabel(j.source)] || 0) + 1));
  const summary = wb.addWorksheet('Summary');
  summary.columns = [{ width: 34 }, { width: 18 }];
  summary.addRow(['JobRadar data export']).font = { bold: true, size: 16 };
  summary.addRow(['Generated', new Date().toLocaleString('en-IN')]);
  summary.addRow([]);
  [
    ['Total jobs', jobs.length],
    ['Jobs posted in last 24h', jobs.filter((j) => Date.now() - new Date(j.posted_eff) < 864e5).length],
    ['Companies', companies.length],
    ['Contacts', contacts.length],
    ['  Recruiters', contacts.filter((c) => c.role === 'recruiter').length],
    ['  HR', contacts.filter((c) => c.role === 'hr').length],
    ['  Decision makers', contacts.filter((c) => c.role === 'decision_maker').length],
  ].forEach((r) => summary.addRow(r));
  summary.addRow([]);
  const h = summary.addRow(['Jobs by source', 'Count']);
  h.font = { bold: true };
  const ranked = Object.entries(bySource).sort((a, b) => b[1] - a[1]);
  ranked.slice(0, 15).forEach((r) => summary.addRow(r));
  if (ranked.length > 15) {
    summary.addRow([`Other sources (${ranked.length - 15})`, ranked.slice(15).reduce((n, r) => n + r[1], 0)]);
  }
  summary.getColumn(2).alignment = { horizontal: 'left' };

  addSheet(wb, 'Jobs', [
    { header: 'Job Title', key: 'title', width: 42 },
    { header: 'Company', key: 'company', width: 28 },
    { header: 'Location', key: 'location', width: 26 },
    { header: 'Posted On', key: 'posted', width: 18, style: { numFmt: 'dd-mmm-yyyy hh:mm' } },
    { header: 'Date Exact?', key: 'exact', width: 11 },
    { header: 'Source', key: 'source', width: 22 },
    { header: 'Job Link', key: 'url', width: 40 },
    { header: 'Job Type', key: 'type', width: 16 },
    { header: 'Experience', key: 'exp', width: 16 },
    { header: 'Salary', key: 'salary', width: 16 },
    { header: 'Skills / Tags', key: 'tags', width: 30 },
    { header: 'Posted By', key: 'poster', width: 22 },
    { header: 'Poster Title', key: 'ptitle', width: 24 },
    { header: 'Poster Email', key: 'pemail', width: 28 },
    { header: 'Poster Profile', key: 'pprofile', width: 30 },
    { header: 'Company Recruiters / HR', key: 'hr', width: 50 },
    { header: 'Company Decision Makers', key: 'dm', width: 50 },
    { header: 'Company Website', key: 'website', width: 28 },
    { header: 'Industry', key: 'industry', width: 24 },
    { header: 'Job Description', key: 'desc', width: 80 },
  ], jobs.map((j) => ({
    title: j.title, company: j.company_name, location: j.location, posted: j.posted_eff ? new Date(j.posted_eff) : null,
    exact: j.posted_at ? 'Yes' : 'First seen', source: sourceLabel(j.source), url: link(j.url === '#' ? null : j.url),
    type: j.job_type, exp: j.experience, salary: j.salary, tags: (j.tags || []).join(', '), poster: j.poster_name,
    ptitle: j.poster_title, pemail: mail(j.poster_email), pprofile: link(j.poster_profile_url), hr: j.company_hr, dm: j.company_dm,
    website: link(j.website && !/^https?:/i.test(j.website) ? 'https://' + j.website : j.website), industry: j.industry,
    desc: clip(j.description),
  })), { wrap: [20] });

  addSheet(wb, 'Companies', [
    { header: 'Company', key: 'name', width: 32 },
    { header: 'Open Jobs (in app)', key: 'jobs', width: 14 },
    { header: 'Contacts', key: 'contacts', width: 10 },
    { header: 'Website', key: 'website', width: 30 },
    { header: 'LinkedIn', key: 'li', width: 36 },
    { header: 'Industry', key: 'industry', width: 28 },
    { header: 'Size', key: 'size', width: 18 },
    { header: 'Headquarters / Address', key: 'hq', width: 44 },
    { header: 'Phone', key: 'phone', width: 20 },
    { header: 'Emails', key: 'emails', width: 34 },
    { header: 'About', key: 'about', width: 80 },
  ], companies.map((c) => ({
    name: c.name, jobs: c.job_count, contacts: c.contact_count,
    website: link(c.website && !/^https?:/i.test(c.website) ? 'https://' + c.website : c.website), li: link(c.linkedin_url),
    industry: c.industry, size: c.size, hq: c.headquarters, phone: (c.phones || []).join(', '), emails: (c.emails || []).join(', '),
    about: clip(c.description),
  })), { wrap: [8, 11] });

  addSheet(wb, 'Contacts', [
    { header: 'Company', key: 'company', width: 30 },
    { header: 'Name', key: 'name', width: 26 },
    { header: 'Role Type', key: 'role', width: 16 },
    { header: 'Job Title', key: 'title', width: 36 },
    { header: 'Email', key: 'email', width: 34 },
    { header: 'Email Status', key: 'status', width: 14 },
    { header: 'Phone', key: 'phone', width: 18 },
    { header: 'LinkedIn / Profile', key: 'profile', width: 44 },
    { header: 'Source', key: 'source', width: 22 },
  ], contacts.map((c) => ({
    company: c.company_name, name: c.name || '(HR / careers mailbox)', role: ROLE_LABELS[c.role], title: c.title,
    email: mail(c.email), status: c.email_status, phone: c.phone, profile: link(c.profile_url), source: c.source,
  })));

  return wb;
}

// ---- Single-sheet export: one row per job (+ one row per company that has no jobs) ----
const joinU = (arr) => [...new Set(arr.filter(Boolean))].join('; ');
const who = (c) => [c.name || '(HR mailbox)', c.title && `(${c.title})`].filter(Boolean).join(' ');

export async function buildCombinedWorkbook() {
  const jobs = (await query(
    `SELECT j.*, COALESCE(j.posted_at, j.first_seen_at) AS posted_eff FROM jobs j
     ORDER BY COALESCE(j.posted_at, j.first_seen_at) DESC, j.id DESC`)).rows;
  const companies = (await query(`SELECT * FROM companies ORDER BY name`)).rows;
  const contacts = (await query(`SELECT * FROM contacts ORDER BY id`)).rows;

  const coById = new Map(companies.map((c) => [c.id, c]));
  const ctByCo = new Map();
  contacts.forEach((c) => ctByCo.set(c.company_id, [...(ctByCo.get(c.company_id) || []), c]));
  const hasJob = new Set(jobs.map((j) => j.company_id));

  const site = (w) => link(w && !/^https?:/i.test(w) ? 'https://' + w : w);
  const companyCols = (co, cts = []) => {
    const hr = cts.filter((c) => c.role === 'recruiter' || c.role === 'hr');
    const dm = cts.filter((c) => c.role === 'decision_maker');
    return {
      website: site(co?.website), li: link(co?.linkedin_url), industry: co?.industry, size: co?.size, hq: co?.headquarters,
      cphone: (co?.phones || []).join(', '), cemail: (co?.emails || []).join(', '), about: clip(co?.description, 4000),
      hr: joinU(hr.map(who)), hremail: joinU(hr.map((c) => c.email)), hrphone: joinU(hr.map((c) => c.phone)),
      dm: joinU(dm.map(who)), dmemail: joinU(dm.map((c) => c.email)), dmphone: joinU(dm.map((c) => c.phone)),
      dmli: joinU(dm.map((c) => c.profile_url)),
    };
  };

  const rows = jobs.map((j) => {
    const co = coById.get(j.company_id);
    return {
      type: 'Job', company: j.company_name || co?.name, title: j.title, location: j.location,
      posted: j.posted_eff ? new Date(j.posted_eff) : null, exact: j.posted_at ? 'Yes' : 'First seen',
      source: sourceLabel(j.source), url: link(j.url === '#' ? null : j.url), jtype: j.job_type, exp: j.experience,
      salary: j.salary, tags: (j.tags || []).join(', '), poster: j.poster_name, ptitle: j.poster_title,
      pemail: mail(j.poster_email), pprofile: link(j.poster_profile_url),
      ...companyCols(co, ctByCo.get(j.company_id)), desc: clip(j.description),
    };
  });
  companies.filter((c) => !hasJob.has(c.id)).forEach((co) => rows.push({
    type: 'Company only', company: co.name, ...companyCols(co, ctByCo.get(co.id)),
  }));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'JobRadar';
  wb.created = new Date();
  addSheet(wb, 'JobRadar Data', [
    { header: 'Record', key: 'type', width: 13 },
    { header: 'Company', key: 'company', width: 30 },
    { header: 'Job Title', key: 'title', width: 40 },
    { header: 'Location', key: 'location', width: 24 },
    { header: 'Posted On', key: 'posted', width: 18, style: { numFmt: 'dd-mmm-yyyy hh:mm' } },
    { header: 'Date Exact?', key: 'exact', width: 11 },
    { header: 'Source', key: 'source', width: 20 },
    { header: 'Job Link', key: 'url', width: 36 },
    { header: 'Job Type', key: 'jtype', width: 14 },
    { header: 'Experience', key: 'exp', width: 14 },
    { header: 'Salary', key: 'salary', width: 14 },
    { header: 'Skills / Tags', key: 'tags', width: 28 },
    { header: 'Posted By', key: 'poster', width: 22 },
    { header: 'Poster Title', key: 'ptitle', width: 22 },
    { header: 'Poster Email', key: 'pemail', width: 28 },
    { header: 'Poster Profile', key: 'pprofile', width: 28 },
    { header: 'Recruiters / HR', key: 'hr', width: 44 },
    { header: 'Recruiter / HR Email', key: 'hremail', width: 34 },
    { header: 'Recruiter / HR Phone', key: 'hrphone', width: 22 },
    { header: 'Decision Makers', key: 'dm', width: 44 },
    { header: 'Decision Maker Email', key: 'dmemail', width: 34 },
    { header: 'Decision Maker Phone', key: 'dmphone', width: 22 },
    { header: 'Decision Maker LinkedIn', key: 'dmli', width: 36 },
    { header: 'Company Website', key: 'website', width: 28 },
    { header: 'Company LinkedIn', key: 'li', width: 32 },
    { header: 'Industry', key: 'industry', width: 22 },
    { header: 'Company Size', key: 'size', width: 16 },
    { header: 'Headquarters / Address', key: 'hq', width: 36 },
    { header: 'Company Phone', key: 'cphone', width: 20 },
    { header: 'Company Emails', key: 'cemail', width: 30 },
    { header: 'About Company', key: 'about', width: 60 },
    { header: 'Job Description', key: 'desc', width: 80 },
  ], rows, { wrap: [] });
  return wb;
}
