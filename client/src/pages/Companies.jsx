import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Building2, Search, Globe, Mail } from 'lucide-react';
import { api, timeAgo } from '../api.js';
import { Avatar, Drawer, Empty, Pager, Skeleton } from '../components/ui.jsx';
import { CompanyDetail, JobDetail } from '../components/details.jsx';

export default function Companies({ tick }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [panel, setPanel] = useState(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api.companies({ q, page, pageSize: 24 }).then((d) => live && setData(d)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, page, tick]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Companies</h1>
          <p className="muted">Employers behind the postings, enriched with website, contact and social details.</p>
        </div>
      </div>
      <div className="panel">
        <div className="filters">
          <div className="input-icon"><Search size={15} />
            <input placeholder="Search companies or industries…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
        </div>
        {!data ? <Skeleton /> : !data.rows.length ? (
          <Empty icon={Building2} title="No companies yet" hint="Run a scrape to start collecting employers." />
        ) : (
          <div className="grid">
            {data.rows.map((c, i) => (
              <motion.div
                key={c.id}
                className="company-card"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 12) * 0.03 }}
                whileHover={{ y: -3 }}
                onClick={() => setPanel({ type: 'company', id: c.id })}
              >
                <div className="row gap">
                  <Avatar name={c.name} src={c.logo_url} size={40} />
                  <div className="grow">
                    <b>{c.name}</b>
                    <div className="muted small">{c.industry || c.headquarters || 'Not enriched yet'}</div>
                  </div>
                  <span className="count">{c.job_count}</span>
                </div>
                <div className="row gap muted small">
                  {c.website && <span className="row gap-s"><Globe size={13} /> website</span>}
                  {c.emails?.length > 0 && <span className="row gap-s"><Mail size={13} /> {c.emails.length} email{c.emails.length > 1 ? 's' : ''}</span>}
                  <span className="grow" />
                  <span>{timeAgo(c.latest_job)}</span>
                </div>
              </motion.div>
            ))}
          </div>
        )}
        {data && <Pager page={page} total={data.total} pageSize={24} onPage={setPage} />}
      </div>
      <Drawer wide open={!!panel} onClose={() => setPanel(null)} title={panel?.type === 'job' ? 'Job details' : 'Company'}>
        {panel?.type === 'company' && <CompanyDetail id={panel.id} onOpenJob={(id) => setPanel({ type: 'job', id })} />}
        {panel?.type === 'job' && <JobDetail id={panel.id} onOpenCompany={(id) => setPanel({ type: 'company', id })} onOpenJob={(id) => setPanel({ type: 'job', id })} />}
      </Drawer>
    </>
  );
}
