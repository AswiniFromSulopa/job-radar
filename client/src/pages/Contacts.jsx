import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Users, Search, Mail, Phone, Link2, Send } from 'lucide-react';
import { api, timeAgo } from '../api.js';
import { Avatar, Drawer, Empty, Pager, Skeleton } from '../components/ui.jsx';
import { CompanyDetail, JobDetail } from '../components/details.jsx';
import SendModal from '../components/SendModal.jsx';

const ROLES = [['', 'All'], ['recruiter', 'Recruiters'], ['hr', 'HR'], ['decision_maker', 'Decision makers']];
const LABEL = { recruiter: 'Recruiter', hr: 'HR', decision_maker: 'Decision maker', other: 'Contact' };
const MAIL = [['', 'Any mail status'], ['not_sent', 'Not emailed yet'], ['queued', 'Queued'], ['scheduled', 'Scheduled'], ['sent', 'Sent'], ['failed', 'Failed']];

export default function Contacts({ tick }) {
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [hasEmail, setHasEmail] = useState('');
  const [mailStatus, setMailStatus] = useState('');
  const [hiringHours, setHiringHours] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [panel, setPanel] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [send, setSend] = useState(null);
  const [reload, setReload] = useState(0);

  const filter = useMemo(() => ({ q, role, hasEmail, mailStatus, hiringHours }), [q, role, hasEmail, mailStatus, hiringHours]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api.contacts({ ...filter, page, pageSize: 25 }).then((d) => live && setData(d)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [filter, page, tick, reload]);

  const change = (fn) => { fn(); setPage(1); setPicked(new Set()); setAllMatching(false); };
  const rows = data?.rows || [];
  const selectable = rows.filter((c) => c.email && c.contact_status === 'active');
  const pageAll = selectable.length > 0 && selectable.every((c) => picked.has(c.id));
  const toggle = (id) => { setAllMatching(false); setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; }); };
  const togglePage = () => { setAllMatching(false); setPicked((p) => { const n = new Set(p); selectable.forEach((c) => (pageAll ? n.delete(c.id) : n.add(c.id))); return n; }); };

  const openSend = () => setSend(allMatching
    ? { target: { filter: { ...filter, hasEmail: '1' } }, label: `all ${data.total.toLocaleString()} matching contacts` }
    : { target: { contactIds: [...picked] }, label: `${picked.size} contact${picked.size === 1 ? '' : 's'}` });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Contacts</h1>
          <p className="muted">Recruiters, HR and decision makers collected from job posts, company websites, Hunter.io and your uploads. Tick people and send them an email.</p>
        </div>
      </div>
      <div className="panel">
        <div className="filters">
          <div className="input-icon"><Search size={15} />
            <input placeholder="Search name, email, title, company…" value={q} onChange={(e) => change(() => setQ(e.target.value))} />
          </div>
          <div className="seg">
            {ROLES.map(([v, l]) => (
              <button key={v} className={role === v ? 'on' : ''} onClick={() => change(() => setRole(v))}>
                {role === v && <motion.span layoutId="role-seg" className="seg-pill" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                <span>{l}</span>
              </button>
            ))}
          </div>
          <select value={hasEmail} onChange={(e) => change(() => setHasEmail(e.target.value))}>
            <option value="">With or without email</option><option value="1">Has email</option>
          </select>
          <select value={mailStatus} onChange={(e) => change(() => setMailStatus(e.target.value))}>
            {MAIL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={hiringHours} onChange={(e) => change(() => setHiringHours(e.target.value))}>
            <option value="">Any company</option><option value="24">Hiring (last 24h)</option><option value="168">Hiring (last 7 days)</option>
          </select>
        </div>

        {picked.size > 0 && (
          <div className="sel-bar">
            <b>{allMatching ? data.total.toLocaleString() : picked.size} selected</b>
            {!allMatching && data && data.total > picked.size && <a href="#" onClick={(e) => { e.preventDefault(); setAllMatching(true); }}>Select all {data.total.toLocaleString()} matching</a>}
            <span style={{ flex: 1 }} />
            <a href="#" onClick={(e) => { e.preventDefault(); setPicked(new Set()); setAllMatching(false); }}>Clear</a>
            <button className="btn primary sm" onClick={openSend}><Send size={14} /> Send email</button>
          </div>
        )}

        {!data ? <Skeleton /> : !rows.length ? (
          <Empty icon={Users} title="No contacts found" hint="Open a company and use “Find HR & decision makers”, upload a contacts file, or relax the filters." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr>
                <th className="chk"><input type="checkbox" checked={pageAll} onChange={togglePage} disabled={!selectable.length} title="Select everyone on this page who has an email" /></th>
                <th>Name</th><th>Role</th><th>Company</th><th>Email</th><th>Phone</th><th>Mail</th><th>Source</th>
              </tr></thead>
              <tbody>
                {rows.map((c, i) => {
                  const can = c.email && c.contact_status === 'active';
                  return (
                    <motion.tr key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }}
                      onClick={() => setPanel({ type: 'company', id: c.company_id })}>
                      <td className="chk" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={picked.has(c.id)} disabled={!can} onChange={() => toggle(c.id)} title={can ? '' : c.email ? 'Bounced or unsubscribed' : 'No email address'} />
                      </td>
                      <td>
                        <div className="row gap">
                          <Avatar name={c.name || c.email} size={30} />
                          <div>
                            <b>{c.name || 'HR / careers mailbox'}</b>
                            <div className="muted small">{c.title}</div>
                          </div>
                        </div>
                      </td>
                      <td><span className={'role ' + c.role}>{LABEL[c.role]}</span></td>
                      <td>{c.company_name}</td>
                      <td onClick={(e) => e.stopPropagation()}>{c.email ? <a href={`mailto:${c.email}`}><Mail size={12} /> {c.email}</a> : <span className="muted">—</span>}{c.email && c.email_status && <div className="muted small">{c.email_status.replace(/_/g, ' ')}</div>}</td>
                      <td onClick={(e) => e.stopPropagation()}>{c.phone ? <a href={`tel:${c.phone}`}><Phone size={12} /> {c.phone}</a> : <span className="muted">—</span>}</td>
                      <td>
                        {c.contact_status !== 'active' ? <span className={'status ' + c.contact_status}>{c.contact_status.replace(/_/g, ' ')}</span>
                          : c.mail_status === 'not_sent' ? <span className="muted small">—</span>
                          : <><span className={'status ' + c.mail_status}>{c.mail_status}</span>{c.last_sent_at && <div className="muted small">{timeAgo(c.last_sent_at)}</div>}</>}
                      </td>
                      <td className="muted small">
                        {c.source}{c.profile_url && <> · <a href={c.profile_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><Link2 size={11} /> profile</a></>}
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={page} total={data.total} pageSize={25} onPage={setPage} />}
      </div>
      <Drawer wide open={!!panel} onClose={() => setPanel(null)} title={panel?.type === 'job' ? 'Job details' : 'Company'}>
        {panel?.type === 'company' && <CompanyDetail id={panel.id} onOpenJob={(id) => setPanel({ type: 'job', id })} />}
        {panel?.type === 'job' && <JobDetail id={panel.id} onOpenCompany={(id) => setPanel({ type: 'company', id })} onOpenJob={(id) => setPanel({ type: 'job', id })} />}
      </Drawer>
      {send && <SendModal {...send} onClose={() => setSend(null)} onSent={() => { setPicked(new Set()); setAllMatching(false); setReload((n) => n + 1); }} />}
    </>
  );
}
