import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Download, Search, ArrowUpDown, ExternalLink, SearchX, Flame, CalendarDays, Building, Layers, Sparkles, Loader2 } from 'lucide-react';
import { api, timeAgo, SOURCE_META } from '../api.js';
import { Avatar, Drawer, Empty, LeadBadge, Pager, Skeleton, SourceBadge, toast } from '../components/ui.jsx';
import { CompanyDetail, JobDetail } from '../components/details.jsx';

const RANGES = [
  ['24h', 'Last 24h'],
  ['3d', '3 days'],
  ['7d', '7 days'],
  ['30d', '30 days'],
  ['all', 'All time'],
];
const SOURCES = ['linkedin', 'naukri', 'indeed', 'remoteok', 'remotive', 'arbeitnow', 'upload'];

function Stat({ icon: Icon, label, value, i }) {
  return (
    <motion.div className="stat" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
      <span className="stat-icon"><Icon size={16} /></span>
      <div>
        <div className="stat-value">{value ?? '–'}</div>
        <div className="muted small">{label}</div>
      </div>
    </motion.div>
  );
}

export default function Jobs({ stats, tick }) {
  const [f, setF] = useState({ q: '', source: '', range: '24h', location: '', sort: 'posted', dir: 'desc', page: 1, lead: '' });
  const [data, setData] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [rk, setRk] = useState(0);
  const [loading, setLoading] = useState(true);
  const [panel, setPanel] = useState(null); // {type:'job'|'company', id}
  const debounce = useRef();
  const [qInput, setQInput] = useState('');
  const [locInput, setLocInput] = useState('');

  useEffect(() => {
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => setF((p) => ({ ...p, q: qInput, location: locInput, page: 1 })), 300);
    return () => clearTimeout(debounce.current);
  }, [qInput, locInput]);

  useEffect(() => {
    setLoading(true);
    let live = true;
    api.jobs({ ...f, pageSize: 25 }).then((d) => live && (setData(d), setLoading(false))).catch(() => live && setLoading(false));
    return () => { live = false; };
  }, [f, tick, rk]);

  const gradeAi = async () => {
    setAiBusy(true);
    try {
      const r = await api.aiScoreLeads(data.rows.map((j) => j.id));
      toast(r.error ? `${r.done} graded. ${r.error}` : `${r.done} job(s) graded by AI`, !!r.error && !r.done);
      setRk((t) => t + 1);
    } catch (e) { toast(e.message, true); }
    setAiBusy(false);
  };
  const set = (patch) => setF((p) => ({ ...p, page: 1, ...patch }));
  const sortBy = (col) => set({ sort: col, dir: f.sort === col && f.dir === 'desc' ? 'asc' : 'desc' });
  const Th = ({ col, children }) => (
    <th onClick={() => sortBy(col)} className="sortable">
      {children} <ArrowUpDown size={12} className={f.sort === col ? 'on' : ''} />
    </th>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Jobs</h1>
          <p className="muted">Fresh openings from every connected platform — each row links back to its source.</p>
        </div>
        <div className="row gap" style={{ display: 'flex', gap: 8 }}>
          <button className="btn" disabled={aiBusy || !data?.rows.length} onClick={gradeAi} title="Grade the jobs on this page as hot / warm / nurture / cold with an AI model (OpenRouter)">
            {aiBusy ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />} Grade page with AI
          </button>
          <a className="btn" href="/api/export.xlsx" download><Download size={16} /> Export to Excel</a>
        </div>
      </div>

      <div className="stats">
        <Stat i={0} icon={Flame} label="Posted in last 24h" value={stats?.last24h} />
        <Stat i={1} icon={Building} label="Companies hiring (24h)" value={stats?.companies24h} />
        <Stat i={2} icon={CalendarDays} label="Last 7 days" value={stats?.last7d} />
        <Stat i={3} icon={Layers} label="Total tracked" value={stats?.total} />
      </div>

      <div className="panel">
        <div className="filters">
          <div className="input-icon"><Search size={15} />
            <input placeholder="Search title, company, description…" value={qInput} onChange={(e) => setQInput(e.target.value)} />
          </div>
          <input className="narrow" placeholder="Location" value={locInput} onChange={(e) => setLocInput(e.target.value)} />
          <select value={f.source} onChange={(e) => set({ source: e.target.value })}>
            <option value="">All sources</option>
            {SOURCES.map((s) => <option key={s} value={s}>{SOURCE_META[s].label}</option>)}
          </select>
          <select value={f.lead} onChange={(e) => set({ lead: e.target.value })} title="Lead status">
            <option value="">All leads</option><option value="hot">Hot</option><option value="warm">Warm</option><option value="nurture">Nurture</option><option value="cold">Cold</option>
          </select>
          <div className="seg">
            {RANGES.map(([v, l]) => (
              <button key={v} className={f.range === v ? 'on' : ''} onClick={() => set({ range: v })}>
                {f.range === v && <motion.span layoutId="seg" className="seg-pill" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                <span>{l}</span>
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? <Skeleton /> : !data?.rows.length ? (
          <Empty icon={SearchX} title="No jobs match" hint="Try a wider time range, or run a scrape from the top right." />
        ) : (
          <div className={'table-wrap' + (loading ? ' dim' : '')}>
            <table>
              <thead>
                <tr>
                  <Th col="title">Job</Th>
                  <Th col="company">Company</Th>
                  <Th col="location">Location</Th>
                  <th>Posted by</th>
                  <Th col="source">Source</Th>
                  <Th col="posted">Posted</Th>
                  <Th col="lead">Lead</Th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.rows.map((j, i) => (
                  <motion.tr
                    key={j.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i, 12) * 0.02 }}
                    onClick={() => setPanel({ type: 'job', id: j.id })}
                  >
                    <td className="title-cell">
                      <b>{j.title}</b>
                      <span className="muted small">{[j.job_type, j.experience, j.salary].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td>
                      <div className="row gap">
                        <Avatar name={j.company_name} src={j.logo_url} />
                        <span>{j.company_name || '—'}</span>
                      </div>
                    </td>
                    <td className="muted">{j.location || '—'}</td>
                    <td>
                      {j.poster_name ? <><div>{j.poster_name}</div><span className="muted small">{j.poster_title}</span></>
                        : j.hr_name ? <><div>{j.hr_name}</div><span className="muted small">Company HR · {j.hr_title}</span></>
                        : <span className="muted">—</span>}
                    </td>
                    <td><SourceBadge source={j.source} /></td>
                    <td className="nowrap" title={new Date(j.posted_at).toLocaleString()}>
                      {timeAgo(j.posted_at)}{j.posted_estimated && <span className="muted small"> *</span>}
                    </td>
                    <td><LeadBadge status={j.lead_status} score={j.lead_score} reason={j.lead_reason} method={j.lead_method} /></td>
                    <td>
                      <a className="icon-btn" href={j.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title="Open original posting">
                        <ExternalLink size={15} />
                      </a>
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={f.page} total={data.total} pageSize={data.pageSize} onPage={(p) => setF((x) => ({ ...x, page: p }))} />}
        <p className="muted small foot">* Source does not publish an exact time; shown as when we first saw the job.</p>
      </div>

      <Drawer wide open={!!panel} onClose={() => setPanel(null)} title={panel?.type === 'company' ? 'Company' : 'Job details'}>
        {panel?.type === 'job' && (
          <JobDetail id={panel.id} onOpenCompany={(id) => setPanel({ type: 'company', id })} onOpenJob={(id) => setPanel({ type: 'job', id })} />
        )}
        {panel?.type === 'company' && <CompanyDetail id={panel.id} onOpenJob={(id) => setPanel({ type: 'job', id })} />}
      </Drawer>
    </>
  );
}
