import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Send, Pause, Play, Ban, RotateCcw, Trash2, Zap, Paperclip } from 'lucide-react';
import { api, timeAgo } from '../api.js';
import { Drawer, Empty, Pager, Skeleton, toast } from '../components/ui.jsx';

const Status = ({ s }) => <span className={'status ' + s}>{s.replace(/_/g, ' ')}</span>;

function Progress({ c }) {
  const { sent, failed, skipped, pending, sending } = c.counts;
  const total = sent + failed + skipped + pending + sending;
  const done = sent + failed + skipped;
  return (
    <div>
      <div className="progress"><i className={done === total && total ? 'done' : ''} style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      <div className="muted small" style={{ marginTop: 3 }}>{sent} sent{failed ? ` · ${failed} failed` : ''}{skipped ? ` · ${skipped} skipped` : ''} · {total} total</div>
    </div>
  );
}

function CampaignDetail({ id, onChanged }) {
  const [d, setD] = useState(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const load = () => api.campaign(id, { status, page }).then(setD).catch((e) => toast(e.message, true));
  useEffect(() => { load(); }, [id, status, page]); // eslint-disable-line
  useEffect(() => {
    const t = setInterval(load, d?.campaign.status === 'running' ? 4000 : 15000);
    return () => clearInterval(t);
  }, [id, status, page, d?.campaign.status]); // eslint-disable-line

  if (!d) return <Skeleton rows={5} />;
  const c = d.campaign;
  const act = async (action, extra) => {
    try { await api.campaignAction(c.id, action, extra); await load(); onChanged(); } catch (e) { toast(e.message, true); }
  };
  const del = async () => {
    if (!confirm('Delete this campaign and its history?')) return;
    try { await api.deleteCampaign(c.id); onChanged(true); } catch (e) { toast(e.message, true); }
  };

  return (
    <div className="detail">
      <div className="row gap" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{c.name}</h2><Status s={c.status} />
      </div>
      <div className="muted small">From {c.from_email} via {c.account_label} · created {timeAgo(c.created_at)}{c.scheduled_at ? ` · scheduled ${new Date(c.scheduled_at).toLocaleString()}` : ''}</div>
      {c.status_note && <div className="notice warn" style={{ marginTop: 10 }}><span>{c.status_note}</span></div>}
      {c.last_error && c.status === 'paused' && <div className="notice err" style={{ marginTop: 10 }}><span>{c.last_error}</span></div>}
      <div style={{ margin: '14px 0' }}><Progress c={c} /></div>
      <div className="row gap" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {['draft', 'paused'].includes(c.status) && <button className="btn sm primary" onClick={() => act('resume')}><Play size={14} /> {c.status === 'draft' ? 'Start' : 'Resume'}</button>}
        {c.status === 'running' && <button className="btn sm" onClick={() => act('pause')}><Pause size={14} /> Pause</button>}
        {c.scheduled_at && c.counts.sent + c.counts.failed === 0 && ['running', 'paused'].includes(c.status) && <button className="btn sm" onClick={() => act('sendNow')}><Zap size={14} /> Send now</button>}
        {c.counts.failed > 0 && <button className="btn sm" onClick={() => act('retryFailed')}><RotateCcw size={14} /> Retry failed</button>}
        {!['completed', 'cancelled'].includes(c.status) && <button className="btn sm danger" onClick={() => confirm('Cancel this campaign? Unsent emails are dropped.') && act('cancel')}><Ban size={14} /> Cancel</button>}
        {c.status !== 'running' && <button className="btn sm danger" onClick={del}><Trash2 size={14} /></button>}
      </div>

      <h4>Message</h4>
      <div className="mail-preview">
        <div className="subj"><b>{c.subject}</b></div>
        <div className="body" dangerouslySetInnerHTML={{ __html: c.body_html }} />
      </div>
      {d.attachments.length > 0 && (
        <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
          {d.attachments.map((f) => <div className="attach" key={f.id}><Paperclip size={13} /><span>{f.filename}</span></div>)}
        </div>
      )}

      <h4>Recipients</h4>
      <div className="seg" style={{ marginBottom: 10 }}>
        {[['', 'All'], ['sent', 'Sent'], ['pending', 'Pending'], ['failed', 'Failed'], ['skipped', 'Skipped']].map(([v, l]) => (
          <button key={v} className={status === v ? 'on' : ''} onClick={() => { setStatus(v); setPage(1); }}>{status === v && <span className="seg-pill" />}<span>{l}</span></button>
        ))}
      </div>
      <ul className="mini-list">
        {d.jobs.map((j) => (
          <li key={j.id} style={{ cursor: 'default' }}>
            <span>{j.name || j.to_email}<div className="muted small">{j.company} · {j.to_email}</div>{j.error && <div className="small" style={{ color: 'var(--red)' }}>{j.error}</div>}</span>
            <span style={{ textAlign: 'right' }}><Status s={j.status} /><div className="muted small">{j.sent_at ? timeAgo(j.sent_at) : ''}</div></span>
          </li>
        ))}
      </ul>
      <Pager page={page} total={d.total} pageSize={d.pageSize} onPage={setPage} />
    </div>
  );
}

export default function Campaigns() {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null);
  const load = () => api.campaigns().then(setList).catch((e) => toast(e.message, true));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    const t = setInterval(load, list?.some((c) => c.status === 'running') ? 4000 : 20000);
    return () => clearInterval(t);
  }, [list]); // eslint-disable-line

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Campaigns</h1>
          <p className="muted">Every email batch you've sent or scheduled. To start one, select contacts on the Contacts page and click “Send email”.</p>
        </div>
      </div>
      <div className="panel">
        {!list ? <Skeleton /> : !list.length ? (
          <Empty icon={Send} title="No campaigns yet" hint="Go to Contacts, tick some people and press Send email." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Campaign</th><th>Status</th><th>Progress</th><th>Sent from</th><th>Created</th></tr></thead>
              <tbody>
                {list.map((c, i) => (
                  <motion.tr key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }} onClick={() => setOpen(c.id)}>
                    <td><b>{c.name}</b><div className="muted small">{c.subject}</div></td>
                    <td><Status s={c.status} />{c.scheduled_at && new Date(c.scheduled_at) > new Date() && <div className="muted small">{new Date(c.scheduled_at).toLocaleString()}</div>}</td>
                    <td style={{ minWidth: 170 }}><Progress c={c} /></td>
                    <td className="muted small">{c.from_email}<div>{c.account_label}</div></td>
                    <td className="muted nowrap">{timeAgo(c.created_at)}{c.created_by_name && <div className="small">{c.created_by_name}</div>}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Drawer open={!!open} onClose={() => setOpen(null)} title="Campaign">
        {open && <CampaignDetail id={open} onChanged={(closed) => { if (closed) setOpen(null); load(); }} />}
      </Drawer>
    </>
  );
}
