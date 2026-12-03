import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { saveJob, upsertCompanyByName, updateCompanyDetails } from './runner.js';
import { upsertContact } from './contacts.js';

const ALIASES = {
  title: ['title', 'job title', 'job role', 'job', 'position', 'role', 'designation'],
  companyName: ['company', 'company name', 'employer', 'organization', 'organisation'],
  location: ['location', 'city', 'job location'],
  url: ['url', 'link', 'job url', 'job link', 'apply link', 'apply url'],
  externalId: ['id', 'external id', 'job id'],
  postedAt: ['posted', 'posted on', 'posted at', 'posted_at', 'date posted', 'posted date', 'date'],
  salary: ['salary', 'ctc', 'compensation'],
  experience: ['experience', 'exp'],
  jobType: ['job type', 'type', 'employment type'],
  description: ['description', 'job description', 'details'],
  tags: ['tags', 'skills', 'keywords'],
  companyWebsite: ['website', 'company website', 'company url', 'domain'],
  platform: ['source', 'platform', 'site'],
  contactName: ['recruiter', 'recruiter name', 'posted by', 'poster', 'poster name', 'contact name', 'name', 'hr name'],
  contactTitle: ['recruiter title', 'poster title', 'contact title', 'designation of contact', 'contact designation'],
  contactEmail: ['recruiter email', 'email', 'contact email', 'hr email', 'email id'],
  contactPhone: ['recruiter phone', 'phone', 'mobile', 'contact phone', 'contact number', 'phone number'],
  contactProfile: ['recruiter profile', 'profile url', 'profile'],
  companyLinkedin: ['company linkedin', 'linkedin', 'linkedin url', 'company linkedin url'],
  companyAddress: ['address', 'company address', 'headquarters', 'hq'],
  companySize: ['company size', 'size', 'employees', 'employee count'],
  companyIndustry: ['industry', 'company industry'],
  companyPhone: ['company phone', 'company phone number', 'company contact'],
  companyAbout: ['about', 'about company', 'company description', 'company about'],
  contactRole: ['role type', 'contact role', 'category'],
};

const norm = (k) => String(k).toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();

function pick(row, field) {
  for (const a of ALIASES[field]) if (row[a] !== undefined && row[a] !== '') return row[a];
  return undefined;
}

function cellValue(v) {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.text) return String(v.text);
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return v.result;
    if (v.hyperlink) return v.hyperlink;
  }
  return typeof v === 'string' ? v.trim() : v;
}

export async function parseFile(file) {
  const name = file.originalname.toLowerCase();
  if (name.endsWith('.json')) {
    const data = JSON.parse(file.buffer.toString('utf8'));
    const list = Array.isArray(data) ? data : Object.values(data).find(Array.isArray);
    if (!list) throw new Error('JSON must be an array of objects (or an object containing one).');
    return list.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [norm(k), typeof v === 'string' ? v.trim() : v])));
  }
  if (!/\.(xlsx|csv)$/.test(name)) throw new Error('Unsupported file type. Use .json, .xlsx or .csv');
  const wb = new ExcelJS.Workbook();
  if (name.endsWith('.csv')) await wb.csv.read(Readable.from(file.buffer));
  else await wb.xlsx.load(file.buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('The file has no sheets');
  const header = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => (header[i] = norm(cellValue(c.value))));
  const out = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const obj = {};
    header.forEach((h, i) => h && (obj[h] = cellValue(row.getCell(i).value)));
    if (Object.values(obj).some((v) => v !== '')) out.push(obj);
  });
  return out;
}

/** Wide layouts: "Recruiter 1 Name", "Decision Maker 3 Email Status", ... -> list of contacts. */
const WIDE = /^(recruiter|decision maker|hr|contact)\s*(\d+)\s*(name|job title|title|email|email status|phone|linkedin)$/;
const FIELD = { name: 'name', 'job title': 'title', title: 'title', email: 'email', 'email status': 'emailStatus', phone: 'phone', linkedin: 'profileUrl' };

function wideContacts(r) {
  const groups = {};
  for (const [k, v] of Object.entries(r)) {
    const m = WIDE.exec(k);
    if (!m || v === '' || v == null) continue;
    (groups[`${m[1]}|${m[2]}`] ||= { role: m[1] === 'decision maker' ? 'decision_maker' : m[1] === 'recruiter' ? 'recruiter' : m[1] === 'hr' ? 'hr' : 'other' })[FIELD[m[3]]] = String(v).trim();
  }
  return Object.values(groups).filter((g) => g.name || g.email);
}

function sourceFromUrl(url, platform) {
  if (platform) return `upload:${String(platform).trim()}`;
  try {
    const h = new URL(url).hostname.replace(/^(www|in|careers?)\./, '');
    if (/linkedin\./.test(h)) return 'upload:LinkedIn';
    if (/naukri\./.test(h)) return 'upload:Naukri';
    if (/indeed\./.test(h)) return 'upload:Indeed';
    return `upload:${h}`;
  } catch {
    return 'upload';
  }
}

const toDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d) ? null : d;
};

export async function importRows(rows, type) {
  const res = { type, total: rows.length, inserted: 0, updated: 0, skipped: 0, errors: [] };
  for (const [i, r] of rows.entries()) {
    try {
      const companyName = String(pick(r, 'companyName') ?? '').trim();
      if (!companyName) { res.skipped++; res.errors.push(`Row ${i + 2}: missing company`); continue; }
      const contact = {
        name: pick(r, 'contactName'), title: pick(r, 'contactTitle') ?? (type === 'contacts' ? pick(r, 'title') : undefined), email: pick(r, 'contactEmail'),
        phone: pick(r, 'contactPhone'), role: pick(r, 'contactRole'),
        profileUrl: pick(r, 'contactProfile') ?? (type === 'contacts' ? r['linkedin'] : undefined),
      };
      const website = pick(r, 'companyWebsite');

      if (type === 'contacts') {
        const companyId = await upsertCompanyByName(companyName, website);
        const ok = await upsertContact({
          ...contact, name: contact.name && String(contact.name), title: contact.title && String(contact.title),
          email: contact.email && String(contact.email), phone: contact.phone && String(contact.phone),
          companyId, source: 'Upload',
        });
        ok ? res.inserted++ : res.updated++;
        continue;
      }

      const title = String(pick(r, 'title') ?? '').trim();
      if (!title) { res.skipped++; res.errors.push(`Row ${i + 2}: missing job title`); continue; }
      const url = String(pick(r, 'url') ?? '').trim();
      const tags = pick(r, 'tags');
      const job = {
        externalId: String(pick(r, 'externalId') || crypto.createHash('md5').update(`${title}|${companyName}|${url}`).digest('hex')),
        url: url || '#',
        title, companyName,
        companyWebsite: website ? String(website) : null,
        location: pick(r, 'location') && String(pick(r, 'location')),
        postedAt: toDate(pick(r, 'postedAt')),
        salary: pick(r, 'salary') != null ? String(pick(r, 'salary')) : null,
        experience: pick(r, 'experience') != null ? String(pick(r, 'experience')) : null,
        jobType: pick(r, 'jobType') && String(pick(r, 'jobType')),
        description: pick(r, 'description') && String(pick(r, 'description')),
        tags: Array.isArray(tags) ? tags.map(String) : tags ? String(tags).split(/[,;|]/).map((s) => s.trim()).filter(Boolean) : [],
        poster: contact.name ? {
          name: String(contact.name), title: contact.title && String(contact.title),
          profileUrl: contact.profileUrl && String(contact.profileUrl),
          email: contact.email && String(contact.email), phone: contact.phone && String(contact.phone),
        } : contact.email ? { email: String(contact.email), phone: contact.phone && String(contact.phone) } : null,
      };
      const out = await saveJob(sourceFromUrl(url, pick(r, 'platform')), job);
      out.inserted ? res.inserted++ : res.updated++;

      // company profile columns + every recruiter / decision-maker group on the row
      const str = (f) => (pick(r, f) != null && pick(r, f) !== '' ? String(pick(r, f)).trim() : null);
      if (out.companyId) {
        await updateCompanyDetails(out.companyId, {
          website: website ? String(website) : null, linkedin: str('companyLinkedin'), headquarters: str('companyAddress'),
          size: str('companySize'), industry: str('companyIndustry'), phone: str('companyPhone'), description: str('companyAbout'),
        });
        for (const c of wideContacts(r)) {
          if (await upsertContact({ ...c, companyId: out.companyId, jobId: out.id, source: 'Upload' })) res.contacts = (res.contacts || 0) + 1;
        }
      }
    } catch (e) {
      res.skipped++;
      if (res.errors.length < 20) res.errors.push(`Row ${i + 2}: ${e.message}`);
    }
  }
  return res;
}
