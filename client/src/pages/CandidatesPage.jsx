import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { UserSearch, Search } from 'lucide-react';
import { api } from '../api.js';
import { Empty, Pager, Skeleton } from '../components/ui.jsx';
import { CandidateRow } from '../components/Candidates.jsx';

export default function CandidatesPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [otw, setOtw] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api.candidates({ q, status, otw, page, pageSize: 25 }).then((d) => live && setData(d)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, status, otw, page]);

  const replace = (u) => setData((d) => ({ ...d, rows: d.rows.map((x) => (x.id === u.id ? { ...x, ...u } : x)) }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Candidates</h1>
          <p className="muted">Everyone found for your jobs. Open a job and press “Find candidates” to add more.</p>
        </div>
      </div>
      <div className="panel">
        <div className="filters">
          <div className="input-icon"><Search size={15} /><input placeholder="Search name, headline, company, location…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Any status</option><option value="new">New</option><option value="shortlisted">Shortlisted</option><option value="contacted">Contacted</option><option value="rejected">Hidden</option>
          </select>
          <select value={otw} onChange={(e) => { setOtw(e.target.value); setPage(1); }}>
            <option value="">All</option><option value="1">Open-to-work text only</option>
          </select>
        </div>
        {!data ? <Skeleton /> : !data.rows.length ? (
          <Empty icon={UserSearch} title="No candidates yet" hint="Open any job and press “Find candidates”." />
        ) : (
          <ul className="mini-list" style={{ padding: '4px 16px' }}>
            {data.rows.map((c, i) => (
              <motion.div key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.02 }}>
                <CandidateRow c={c} onChange={replace} />
                {c.best_job && <div className="muted small" style={{ margin: '-4px 0 8px 44px' }}>Best fit: {c.best_job}{c.job_count > 1 ? ` (+${c.job_count - 1} more)` : ''}</div>}
              </motion.div>
            ))}
          </ul>
        )}
        {data && <Pager page={page} total={data.total} pageSize={25} onPage={setPage} />}
      </div>
    </>
  );
}
