// One definition of "which contacts" shared by the Contacts list and by campaigns (queries use `contacts x JOIN companies c`).
export function contactWhere(f = {}, params = []) {
  const where = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  if (f.role) where.push(`x.role = ${add(f.role)}`);
  if (f.companyId) where.push(`x.company_id = ${add(Number(f.companyId))}`);
  if (f.q) { const n = add(`%${f.q}%`); where.push(`(x.name ILIKE ${n} OR x.email ILIKE ${n} OR x.title ILIKE ${n} OR c.name ILIKE ${n})`); }
  if (f.hasEmail === '1' || f.hasEmail === true) where.push(`x.email IS NOT NULL AND x.email <> ''`);
  if (f.mailStatus) where.push(`x.mail_status = ${add(f.mailStatus)}`);
  if (f.contactStatus) where.push(`x.contact_status = ${add(f.contactStatus)}`);
  if (f.hiringHours) {
    where.push(`EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = c.id AND COALESCE(j.posted_at, j.first_seen_at) >= now() - make_interval(hours => ${add(Number(f.hiringHours))}::int))`);
  }
  return { where, params };
}
