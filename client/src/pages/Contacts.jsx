import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Users, Search, Mail, Phone, Link2 } from 'lucide-react';
import { api } from '../api.js';
import { Avatar, Drawer, Empty, Pager, Skeleton } from '../components/ui.jsx';
import { CompanyDetail, JobDetail } from '../components/details.jsx';

const ROLES = [['', 'All'], ['recruiter', 'Recruiters'], ['hr', 'HR'], ['decision_maker', 'Decision makers']];
const LABEL = { recruiter: 'Recruiter', hr: 'HR', decision_maker: 'Decision maker', other: 'Contact' };

export default function Contacts({ tick }) {
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [panel, setPanel] = useState(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api.contacts({ q, role, page, pageSize: 25 }).then((d) => live && setData(d)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, role, page, tick]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Contacts</h1>
          <p className="muted">Recruiters, HR and decision makers collected from job posts, company websites, Hunter.io and your uploads.</p>
        </div>
      </div>
      <div className="panel">
        <div className="filters">
          <div className="input-icon"><Search size={15} />
            <input placeholder="Search name, email, title, company…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <div className="seg">
            {ROLES.map(([v, l]) => (
              <button key={v} className={role === v ? 'on' : ''} onClick={() => { setRole(v); setPage(1); }}>
                {role === v && <motion.span layoutId="role-seg" className="seg-pill" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                <span>{l}</span>
              </button>
            ))}
          </div>
        </div>
        {!data ? <Skeleton /> : !data.rows.length ? (
          <Empty icon={Users} title="No contacts yet" hint="Open a company and use “Find HR & decision makers”, or upload a contacts file." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Role</th><th>Company</th><th>Email</th><th>Phone</th><th>Source</th></tr></thead>
              <tbody>
                {data.rows.map((c, i) => (
                  <motion.tr key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }}
                    onClick={() => setPanel({ type: 'company', id: c.company_id })}>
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
                    <td className="muted small">
                      {c.source}{c.profile_url && <> · <a href={c.profile_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><Link2 size={11} /> profile</a></>}
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={page} total={data.total} pageSize={25} onPage={setPage} />}
      </div>
      <Drawer open={!!panel} onClose={() => setPanel(null)} title={panel?.type === 'job' ? 'Job details' : 'Company'}>
        {panel?.type === 'company' && <CompanyDetail id={panel.id} onOpenJob={(id) => setPanel({ type: 'job', id })} />}
        {panel?.type === 'job' && <JobDetail id={panel.id} onOpenCompany={(id) => setPanel({ type: 'company', id })} onOpenJob={(id) => setPanel({ type: 'job', id })} />}
      </Drawer>
    </>
  );
}
