import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Paperclip, Send, ShieldCheck, X, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Field, Modal, toast } from './ui.jsx';
import { useMe } from '../auth.jsx';

const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const defaultWhen = () => { const d = new Date(Date.now() + 2 * 3600 * 1000); d.setMinutes(0, 0, 0); return toLocalInput(d); };
const fmt = (d) => d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const MIN_AHEAD = 2 * 60 * 1000;
const MAX_FILES = 5;
const MAX_TOTAL = 10 * 1024 * 1024;
const size = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

// Pick a template + mailbox and queue the emails. Sending happens in the background worker with safe delays.
// `target` is either { contactIds } or { filter }; `label` describes the recipients in the title.
export default function SendModal({ onClose, target, label, onSent }) {
  const me = useMe();
  const [templates, setTemplates] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [counts, setCounts] = useState(null);
  const [templateId, setTemplateId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [mode, setMode] = useState('now');
  const [when, setWhen] = useState(defaultWhen);
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(null);
  const [testTo, setTestTo] = useState('');
  const [busy, setBusy] = useState('');
  const fileInput = useRef();

  useEffect(() => {
    api.templates().then((t) => { setTemplates(t); setTemplateId(String(t[0]?.id ?? '')); });
    api.accounts().then((a) => {
      setAccounts(a);
      const ok = (x) => x.is_active && (x.provider === 'smtp' || x.connected);
      const first = a.find((x) => x.id === me.sender_account_id && ok(x)) || a.find(ok);
      if (first) setAccountId(String(first.id));
    });
    api.recipients(target).then(setCounts).catch((e) => toast(e.message, true));
  }, []); // eslint-disable-line

  const tpl = templates?.find((t) => String(t.id) === templateId);
  const acc = accounts?.find((a) => String(a.id) === accountId);
  const usable = (accounts || []).filter((a) => a.is_active && (a.provider === 'smtp' || a.connected));
  const aliases = acc?.provider === 'google' ? (acc.aliases || []).filter((a) => a.verified) : [];
  useEffect(() => { setFromEmail(acc?.provider === 'google' ? acc.google_email : ''); }, [accountId]); // eslint-disable-line

  useEffect(() => {
    if (!tpl) return setPreview(null);
    let live = true;
    api.preview({ subject: tpl.subject, bodyHtml: tpl.body_html, contactId: target.contactIds?.[0] }).then((p) => live && setPreview(p)).catch(() => {});
    return () => { live = false; };
  }, [tpl?.id]); // eslint-disable-line

  const whenDate = new Date(when);
  const whenOk = !Number.isNaN(whenDate.getTime()) && whenDate.getTime() >= Date.now() + MIN_AHEAD;
  const total = files.reduce((n, f) => n + f.size, 0);
  const count = counts?.sendable ?? 0;

  const eta = useMemo(() => {
    if (!acc || !count) return null;
    const left = Math.max(1, acc.daily_limit - acc.sent.day);
    const days = Math.ceil(Math.max(0, count - left) / Math.min(acc.daily_limit, acc.hourly_limit * 24)) + 1;
    return { days, minutes: Math.max(1, Math.ceil((count * (acc.min_delay_sec + acc.max_delay_sec) / 2) / 60)) };
  }, [acc, count]);

  async function addFiles(list) {
    if (!list?.length) return;
    setUploading(true);
    let cur = files;
    for (const f of Array.from(list)) {
      if (cur.length >= MAX_FILES) { toast(`At most ${MAX_FILES} attachments per email`, true); break; }
      if (cur.reduce((n, x) => n + x.size, 0) + f.size > MAX_TOTAL) { toast(`${f.name} does not fit: attachments can total ${size(MAX_TOTAL)} per email`, true); continue; }
      try { cur = [...cur, await api.uploadAttachment(f)]; setFiles(cur); } catch (e) { toast(e.message, true); }
    }
    setUploading(false);
  }
  const dropFile = (id) => { setFiles((l) => l.filter((f) => f.id !== id)); api.deleteAttachment(id); };
  const close = () => { files.forEach((f) => api.deleteAttachment(f.id)); onClose(); };

  const payload = () => ({ ...target, templateId: Number(templateId), accountId: Number(accountId), fromEmail, attachmentIds: files.map((f) => f.id) });

  async function submit() {
    if (mode === 'later' && !whenOk) return toast('Pick a time at least 2 minutes from now', true);
    setBusy('send');
    try {
      const r = await api.sendCampaign({ ...payload(), ...(mode === 'later' ? { scheduledAt: whenDate.toISOString() } : {}) });
      toast(mode === 'later' ? `${r.recipients} email${r.recipients === 1 ? '' : 's'} scheduled for ${fmt(whenDate)}` : r.recipients === 1 ? 'Email queued. Sending now.' : `${r.recipients} emails queued`);
      setFiles([]); // now owned by the campaign
      onSent?.(r);
      onClose();
    } catch (e) { toast(e.message, true); }
    setBusy('');
  }

  async function test() {
    setBusy('test');
    try {
      await api.sendTest({ to: testTo, subject: tpl.subject, bodyHtml: tpl.body_html, accountId: Number(accountId), fromEmail, attachmentIds: files.map((f) => f.id), contactId: target.contactIds?.[0] });
      toast(`Test email sent to ${testTo}`);
    } catch (e) { toast(e.message, true); }
    setBusy('');
  }

  const loading = !templates || !accounts;
  const blocked = !loading && (!templates.length || !usable.length);
  const skipped = counts ? counts.selected - counts.sendable : 0;

  return (
    <Modal
      open
      wide
      onClose={close}
      title={label ? `Send email to ${label}` : 'Send email'}
      footer={
        <>
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={submit} disabled={blocked || loading || busy || !count || (mode === 'later' && !whenOk)}>
            {busy === 'send' ? <Loader2 size={16} className="spin" /> : mode === 'later' ? <CalendarClock size={16} /> : <Send size={16} />}
            {mode === 'later' ? 'Schedule' : 'Send'} {count > 1 ? `to ${count.toLocaleString()}` : ''}
          </button>
        </>
      }
    >
      {loading ? <p className="muted">Loading…</p> : blocked ? (
        <div className="notice warn">
          <span>
            {!templates.length && <>Create a template first (<Link to="/templates">Templates</Link>). </>}
            {!usable.length && (me.role === 'admin' ? <>Connect a mailbox first (<Link to="/mailboxes">Mailboxes</Link>).</> : <>No sender mailbox is assigned to you yet. Ask an admin to assign one.</>)}
          </span>
        </div>
      ) : (
        <>
          {counts && (
            <div className={'notice' + (count ? '' : ' err')}>
              <span>
                <b>{count.toLocaleString()}</b> of {counts.selected.toLocaleString()} selected contact{counts.selected === 1 ? '' : 's'} can be emailed.
                {skipped > 0 && ` ${skipped.toLocaleString()} skipped: no email address, bounced, unsubscribed, or already queued.`}
              </span>
            </div>
          )}
          <div className="grid2">
            <Field label="Template">
              <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Send from" hint={acc ? `${acc.sent.day}/${acc.daily_limit} sent today` : undefined}>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {usable.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </Field>
          </div>
          {aliases.length > 1 && (
            <Field label="From address">
              <select value={fromEmail} onChange={(e) => setFromEmail(e.target.value)}>
                {aliases.map((a) => <option key={a.email} value={a.email}>{a.name ? `${a.name} <${a.email}>` : a.email}</option>)}
              </select>
            </Field>
          )}

          {preview && (
            <div className="mail-preview">
              <div className="subj"><span className="muted small">Preview{preview.to ? ` (for ${preview.to})` : ''} · </span><b>{preview.subject}</b></div>
              <div className="body" dangerouslySetInnerHTML={{ __html: preview.html }} />
            </div>
          )}

          <div>
            <div className="seg">
              {[['now', 'Send now', Send], ['later', 'Schedule', CalendarClock]].map(([k, l, Icon]) => (
                <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>
                  {mode === k && <span className="seg-pill" />}
                  <span><Icon size={13} style={{ verticalAlign: -2 }} /> {l}</span>
                </button>
              ))}
            </div>
            {mode === 'later' && (
              <div style={{ marginTop: 10, maxWidth: 280 }}>
                <Field label="Send at" hint={whenOk ? `Starts ${fmt(whenDate)}. Emails go out one by one from then until all are sent.` : 'Pick a time at least 2 minutes from now.'}>
                  <input type="datetime-local" value={when} min={toLocalInput(new Date(Date.now() + MIN_AHEAD))} onChange={(e) => setWhen(e.target.value)} />
                </Field>
              </div>
            )}
          </div>

          <div>
            <div className="row" style={{ justifyContent: 'space-between', display: 'flex', alignItems: 'center', marginBottom: 6 }}>
              <span className="lbl" style={{ fontSize: 13, fontWeight: 600 }}>Attachments <span className="muted" style={{ fontWeight: 400 }}>(sent with every email)</span></span>
              <button className="btn sm" onClick={() => fileInput.current?.click()} disabled={uploading || files.length >= MAX_FILES}>
                {uploading ? <Loader2 size={14} className="spin" /> : <Paperclip size={14} />} Add file
              </button>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            </div>
            {files.length ? (
              <div style={{ display: 'grid', gap: 6 }}>
                {files.map((f) => (
                  <div className="attach" key={f.id}>
                    <Paperclip size={13} /><span title={f.filename}>{f.filename}</span><span className="muted small">{size(f.size)}</span>
                    <button className="icon-btn" onClick={() => dropFile(f.id)}><X size={14} /></button>
                  </div>
                ))}
                <span className="muted small">{files.length} of {MAX_FILES} files · {size(total)} of {size(MAX_TOTAL)}</span>
              </div>
            ) : <span className="muted small">None. Up to {MAX_FILES} files, {size(MAX_TOTAL)} in total. Programs and scripts (.exe, .js …) are blocked by mail providers.</span>}
          </div>

          {eta && (
            <div className="notice">
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                Emails go out one by one with a {acc.min_delay_sec}–{acc.max_delay_sec}s delay (limit {acc.daily_limit}/day, {acc.hourly_limit}/hour) to protect your sender reputation.
                {count > 1 && (eta.days > 1 ? ` This will take about ${eta.days} days and continue automatically.` : ` Expect about ${eta.minutes < 60 ? `${eta.minutes} min` : `${(eta.minutes / 60).toFixed(1)} h`}.`)}
                {' '}Every email includes an unsubscribe link.
              </span>
            </div>
          )}

          <div className="row" style={{ display: 'flex', gap: 8, alignItems: 'flex-end', borderTop: '1px solid var(--line)', paddingTop: 14 }}>
            <div style={{ flex: 1 }}><Field label="Send a test to yourself first"><input type="email" placeholder="you@example.com" value={testTo} onChange={(e) => setTestTo(e.target.value)} /></Field></div>
            <button className="btn" onClick={test} disabled={!testTo || busy}>{busy === 'test' ? <Loader2 size={14} className="spin" /> : null} Send test</button>
          </div>
        </>
      )}
    </Modal>
  );
}
