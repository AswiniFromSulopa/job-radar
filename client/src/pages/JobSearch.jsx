import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Loader2, ExternalLink, Globe } from 'lucide-react';
import { api } from '../api.js';
import { Field, toast } from '../components/ui.jsx';

const SITES = ['naukri.com', 'linkedin.com/jobs', 'in.indeed.com', 'shine.com', 'foundit.in', 'instahyre.com', 'internshala.com', 'cutshort.io', 'apna.co', 'timesjobs.com'];
const FRESH = [['24h', '1 day'], ['3d', '3 days'], ['7d', '1 week'], ['30d', '1 month'], ['any', 'Any time']];
const DETAIL = { full: ['Full details', 'completed'], page: ['Page text', 'running'], snippet: ['Search snippet only', ''] };

export default function JobSearch() {
  const [f, setF] = useState({ site: 'naukri.com', keywords: '', location: '', freshness: '24h', pages: 2, extract: true, indiaOnly: true });
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const q = ['site:' + f.site.replace(/^https?:\/\/(www\.)?/, ''), f.keywords, f.location].filter((x) => x.trim() && x !== 'site:').join(' ');

  const run = async (e) => {
    e?.preventDefault();
    setBusy(true); setRes(null);
    try { setRes(await api.jobSearch({ ...f, pages: Number(f.pages) })); }
    catch (err) { toast(err.message, true); }
    setBusy(false);
  };
  const count = (s) => res?.results.filter((r) => r.status === s).length || 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Job search</h1>
          <p className="muted">Search any job site through Google (Serper), e.g. <code>site:naukri.com python developer</code> from the last 24 hours. Found jobs are saved straight into Jobs.</p>
        </div>
      </div>

      <form className="panel" style={{ padding: 20, display: 'grid', gap: 14 }} onSubmit={run}>
        <Field label="Website">
          <input value={f.site} onChange={set('site')} placeholder="naukri.com" list="job-sites" />
          <datalist id="job-sites">{SITES.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <div className="chips-row">{SITES.slice(0, 6).map((s) => <button type="button" key={s} className={'chip' + (f.site === s ? ' on' : '')} onClick={() => setF((p) => ({ ...p, site: s }))}>{s}</button>)}</div>
        <div className="grid2">
          <Field label="Role / keywords"><input value={f.keywords} onChange={set('keywords')} placeholder="e.g. python developer, sales manager" /></Field>
          <Field label="Location"><input value={f.location} onChange={set('location')} placeholder="e.g. Pune (optional)" /></Field>
        </div>
        <div className="grid2">
          <Field label="Freshness">
            <div className="seg">{FRESH.map(([v, l]) => <button type="button" key={v} className={f.freshness === v ? 'on' : ''} onClick={() => setF((p) => ({ ...p, freshness: v }))}>{f.freshness === v && <span className="seg-pill" />}<span>{l}</span></button>)}</div>
          </Field>
          <Field label="Result pages" hint="10 results per page. Each page uses 1 Serper credit.">
            <select value={f.pages} onChange={set('pages')}><option value={1}>1 (up to 10 jobs)</option><option value={2}>2 (up to 20 jobs)</option><option value={3}>3 (up to 30 jobs)</option></select>
          </Field>
        </div>
        <div className="row" style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
          <label className="check"><input type="checkbox" checked={f.extract} onChange={set('extract')} /> Open each job page to extract full details</label>
          <label className="check"><input type="checkbox" checked={f.indiaOnly} onChange={set('indiaOnly')} /> India jobs only</label>
        </div>
        <div className="between" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <code className="small" style={{ wordBreak: 'break-all' }}>{q || 'site:…'}</code>
          <button className="btn primary" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Search size={15} />} {busy ? 'Searching…' : 'Search & import jobs'}</button>
        </div>
        {busy && f.extract && <p className="muted small" style={{ margin: 0 }}>Opening each job page politely, one at a time, so this can take up to a minute.</p>}
      </form>

      {res && (
        <div className="panel" style={{ marginTop: 16 }}>
          <div style={{ padding: '14px 18px' }} className="between">
            <b>{res.fetched} results found · {count('new')} new · {count('existing')} already saved{count('skipped') ? ` · ${count('skipped')} skipped` : ''}</b>
            <Link className="btn sm" to="/">View in Jobs</Link>
          </div>
          {!res.results.length ? <p className="muted" style={{ padding: '0 18px 18px' }}>Google returned nothing for this search. Try broader keywords or a longer freshness.</p> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Job</th><th>Company</th><th>Location</th><th>Data</th><th>Result</th><th /></tr></thead>
              <tbody>{res.results.map((r, i) => (
                <tr key={i} style={{ cursor: 'default' }}>
                  <td><b>{r.title}</b></td>
                  <td>{r.company || <span className="muted">—</span>}</td>
                  <td className="small">{r.location || <span className="muted">—</span>}</td>
                  <td><span className={'status ' + (DETAIL[r.detail]?.[1] || '')}>{DETAIL[r.detail]?.[0] || r.detail}</span></td>
                  <td><span className={'status ' + (r.status === 'new' ? 'completed' : r.status === 'skipped' ? 'failed' : '')}>{r.status}</span>{r.note && <div className="muted small">{r.note}</div>}</td>
                  <td><a className="btn sm" href={r.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /></a></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </div>
      )}
      <p className="muted small" style={{ marginTop: 12 }}><Globe size={12} style={{ verticalAlign: -2 }} /> Uses your Serper key from Settings. Pages are fetched with a normal request; if a site blocks it, the job is saved from the search result text instead — nothing is bypassed.</p>
    </>
  );
}
