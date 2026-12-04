import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Search, ShieldAlert, Star, UserCheck, X, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Avatar } from './ui.jsx';
import { toast } from './ui.jsx';
import { useMe } from '../auth.jsx';

export function OtwBadge({ v }) {
  return v === 'signal'
    ? <span className="status completed" title="The public profile text says open to work. Not confirmed by the candidate.">Open to work (public text)</span>
    : <span className="status" title="No open-to-work text found in the public snippet">No signal</span>;
}

export function CandidateRow({ c, onChange }) {
  const set = async (status) => { try { onChange(await api.updateCandidate(c.id, { status })); } catch (e) { toast(e.message, true); } };
  return (
    <li style={{ cursor: 'default', display: 'block' }}>
      <div className="row gap" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <Avatar name={c.name} size={34} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row gap" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <b>{c.name}</b>
            {c.score != null && <span className="role-chip" title="How closely the public profile text matches this job">{c.score}% match</span>}
            {c.status !== 'new' && <span className={'status ' + (c.status === 'shortlisted' ? 'completed' : c.status === 'rejected' ? 'failed' : 'running')}>{c.status}</span>}
          </div>
          <div className="small">{[c.title, c.company].filter(Boolean).join(' · ') || c.headline}</div>
          <div className="muted small">{c.location || '—'}</div>
          <div style={{ margin: '4px 0' }}><OtwBadge v={c.open_to_work} /></div>
          <div className="row gap" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <a className="btn sm" href={c.profile_url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> LinkedIn profile</a>
            <button className="btn sm" onClick={() => set(c.status === 'shortlisted' ? 'new' : 'shortlisted')}><Star size={13} /> {c.status === 'shortlisted' ? 'Shortlisted' : 'Shortlist'}</button>
            <button className="btn sm" onClick={() => set(c.status === 'contacted' ? 'new' : 'contacted')}><Check size={13} /> {c.status === 'contacted' ? 'Contacted' : 'Mark contacted'}</button>
            <button className="btn sm danger" title="Hide this candidate" onClick={() => set('rejected')}><X size={13} /></button>
          </div>
        </div>
      </div>
    </li>
  );
}

// Section shown inside the job drawer: candidates found for this job's role.
export function JobCandidates({ jobId, onCount }) {
  const me = useMe();
  const [rows, setRows] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [strict, setStrict] = useState(true);
  const [last, setLast] = useState(null);

  const load = () => api.jobCandidates(jobId).then((d) => { setRows(d.rows); onCount?.(d.rows.length); }).catch(() => setRows([]));
  useEffect(() => { setRows(null); setLast(null); load(); api.candConfig().then(setCfg); }, [jobId]); // eslint-disable-line

  const find = async () => {
    setBusy(true);
    try { const r = await api.findCandidates(jobId, strict); setLast(r); await load(); api.candConfig().then(setCfg); }
    catch (e) { toast(e.message, true); }
    setBusy(false);
  };
  const replace = (u) => setRows((l) => l.map((x) => (x.id === u.id ? { ...x, ...u } : x)).filter((x) => x.status !== 'rejected'));

  return (
    <>
      <p className="muted small" style={{ margin: '0 0 12px' }}>People whose public profile text matches this job’s title and skills.</p>
      {cfg && !cfg.configured ? (
        <div className="notice warn"><ShieldAlert size={15} style={{ flexShrink: 0 }} /><span>
          {me.role === 'admin' ? <>Add a Serper (or Google) search key in <Link to="/settings">Settings</Link> to find candidates.</> : 'An admin needs to add the search API key in Settings first.'}
        </span></div>
      ) : (
        <div className="cand-bar">
          <button className="btn primary sm" onClick={find} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Search size={14} />} Find candidates</button>
          <label className="check"><input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} /> Only “open to work”</label>
          {cfg && <span className="muted small cand-usage">{cfg.dailyFree ? `${cfg.usedToday}/${cfg.dailyFree} free searches used today` : `${cfg.usedToday} searches today (${cfg.provider})`}</span>}
        </div>
      )}
      {!strict && <p className="muted small" style={{ marginTop: 8 }}>Without this filter, results can include recruiters and people who are not job seekers.</p>}
      {last && <p className="muted small" style={{ marginTop: 8 }}>{last.provider === 'serper' ? 'Serper' : 'Google'} returned {last.fetched} results · {last.kept} added{last.dropped ? ` · ${last.dropped} skipped (no open-to-work text)` : ''}.</p>}
      {rows && !rows.length && <p className="muted small" style={{ marginTop: 8 }}>No candidates yet. Press “Find candidates”.</p>}
      {rows?.length > 0 && <ul className="mini-list cand-list" style={{ marginTop: 12 }}>{rows.map((c) => <CandidateRow key={c.id} c={c} onChange={replace} />)}</ul>}
      <p className="muted small" style={{ marginTop: 8 }}>
        <UserCheck size={12} style={{ verticalAlign: -2 }} /> Built from public search snippets only. “Open to work” comes from the candidate’s own public text and isn’t confirmed; there are no emails or phone numbers, so reach out through LinkedIn.
      </p>
    </>
  );
}
