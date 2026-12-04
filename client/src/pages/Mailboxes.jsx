import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Mail, Plus, CheckCircle2, AlertTriangle, RefreshCw, Trash2, Power, Loader2, PlugZap } from 'lucide-react';
import { api } from '../api.js';
import { Empty, Field, Modal, Skeleton, toast } from '../components/ui.jsx';

const BLANK = { label: '', host: '', port: 587, secure: false, username: '', password: '', fromName: '', fromEmail: '', dailyLimit: 400, hourlyLimit: 60, minDelaySec: 20, maxDelaySec: 60 };

function SmtpForm({ initial, onClose, onSaved }) {
  const edit = !!initial;
  const [f, setF] = useState(initial ? {
    label: initial.label, host: initial.host, port: initial.port, secure: initial.secure, username: initial.username, password: '',
    fromName: initial.from_name, fromEmail: initial.from_email, dailyLimit: initial.daily_limit, hourlyLimit: initial.hourly_limit,
    minDelaySec: initial.min_delay_sec, maxDelaySec: initial.max_delay_sec,
  } : BLANK);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f };
      if (edit && !body.password) delete body.password;
      const a = edit ? await api.updateAccount(initial.id, body) : await api.addAccount(body);
      onSaved(a);
    } catch (e) { toast(e.message, true); }
    setBusy(false);
  };

  return (
    <Modal open wide onClose={onClose} title={edit ? 'Edit mailbox' : 'Add SMTP mailbox'}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy}>{busy && <Loader2 size={15} className="spin" />} Save</button></>}>
      <Field label="Name" hint="Only you see this, e.g. “Sales – Zoho”"><input value={f.label} onChange={set('label')} /></Field>
      <div className="grid3">
        <Field label="SMTP host"><input value={f.host} onChange={set('host')} placeholder="smtp.zoho.in" /></Field>
        <Field label="Port"><input type="number" value={f.port} onChange={set('port')} /></Field>
        <Field label="Encryption"><select value={f.secure ? 'ssl' : 'tls'} onChange={(e) => setF((p) => ({ ...p, secure: e.target.value === 'ssl' }))}><option value="tls">STARTTLS (587)</option><option value="ssl">SSL (465)</option></select></Field>
      </div>
      <div className="grid2">
        <Field label="Username"><input value={f.username} onChange={set('username')} autoComplete="off" /></Field>
        <Field label="Password" hint={edit ? 'Leave blank to keep the current password' : 'Use an app password where the provider offers one'}><input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></Field>
      </div>
      <div className="grid2">
        <Field label="From name"><input value={f.fromName} onChange={set('fromName')} placeholder="Ajay from Acme" /></Field>
        <Field label="From email"><input type="email" value={f.fromEmail} onChange={set('fromEmail')} placeholder="ajay@acme.com" /></Field>
      </div>
      <h4 style={{ margin: '4px 0 0' }}>Safe sending limits</h4>
      <div className="grid2">
        <Field label="Max per day"><input type="number" value={f.dailyLimit} onChange={set('dailyLimit')} /></Field>
        <Field label="Max per hour"><input type="number" value={f.hourlyLimit} onChange={set('hourlyLimit')} /></Field>
        <Field label="Min delay between emails (sec)"><input type="number" value={f.minDelaySec} onChange={set('minDelaySec')} /></Field>
        <Field label="Max delay between emails (sec)"><input type="number" value={f.maxDelaySec} onChange={set('maxDelaySec')} /></Field>
      </div>
    </Modal>
  );
}

export default function Mailboxes() {
  const [params, setParams] = useSearchParams();
  const [accounts, setAccounts] = useState(null);
  const [config, setConfig] = useState(null);
  const [form, setForm] = useState(null); // null | 'new' | account
  const [busy, setBusy] = useState('');

  const load = () => api.accounts().then(setAccounts).catch((e) => toast(e.message, true));
  useEffect(() => { load(); api.mailConfig().then(setConfig); }, []);

  // Coming back from Google's consent page.
  useEffect(() => {
    const g = params.get('google');
    if (!g) return;
    toast(g === 'connected' ? `Connected ${params.get('email')}` : params.get('msg') || 'Could not connect Google', g !== 'connected');
    setParams({}, { replace: true });
  }, []); // eslint-disable-line

  const run = async (key, fn, ok) => {
    setBusy(key);
    try { await fn(); if (ok) toast(ok); await load(); } catch (e) { toast(e.message, true); await load(); }
    setBusy('');
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Mailboxes</h1>
          <p className="muted">The accounts your emails are sent from. Passwords and tokens are stored encrypted.</p>
        </div>
        <div className="row gap" style={{ display: 'flex' }}>
          {config?.googleConfigured && <a className="btn" href="/api/mail/google/connect"><PlugZap size={16} /> Connect Google</a>}
          <button className="btn primary" onClick={() => setForm('new')}><Plus size={16} /> Add SMTP mailbox</button>
        </div>
      </div>

      {config && !config.googleConfigured && (
        <div className="notice" style={{ marginBottom: 14 }}>
          <span>To send through Gmail / Google Workspace with “send as” aliases, add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> to <code>server/.env</code> (redirect URI <code>{config.appUrl}/api/mail/google/callback</code>) and restart the server. SMTP works without it.</span>
        </div>
      )}

      {!accounts ? <Skeleton rows={3} /> : !accounts.length ? (
        <div className="panel"><Empty icon={Mail} title="No mailbox yet" hint="Add an SMTP mailbox to start sending." /></div>
      ) : (
        <div className="cards">
          {accounts.map((a, i) => {
            const ok = a.is_active && (a.provider === 'smtp' || a.connected);
            return (
              <motion.div key={a.id} className="card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <div className="between">
                  <h3>{a.label}</h3>
                  <span className={'status ' + (ok ? 'completed' : 'paused')}>{!a.is_active ? 'Off' : a.provider === 'google' && !a.connected ? 'Disconnected' : 'Active'}</span>
                </div>
                <div className="muted small">{a.provider === 'google' ? 'Gmail API' : `${a.host}:${a.port}`} · {a.from_name ? `${a.from_name} ` : ''}&lt;{a.from_email}&gt;</div>
                <div className="small">Sent today <b>{a.sent.day}</b>/{a.daily_limit} · this hour <b>{a.sent.hour}</b>/{a.hourly_limit}</div>
                <div className="progress"><i style={{ width: `${Math.min(100, (a.sent.day / a.daily_limit) * 100)}%` }} /></div>
                {a.provider === 'google' && <div className="muted small">{(a.aliases || []).filter((x) => x.verified).length} “send as” address(es)</div>}
                {a.last_error && <div className="notice err"><AlertTriangle size={15} style={{ flexShrink: 0 }} /><span>{a.last_error}</span></div>}
                <div className="row gap" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button className="btn sm" disabled={busy === `t${a.id}`} onClick={() => run(`t${a.id}`, () => api.testAccount(a.id), 'Login works')}>
                    {busy === `t${a.id}` ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />} Test login
                  </button>
                  {a.provider === 'smtp' && <button className="btn sm" onClick={() => setForm(a)}>Edit</button>}
                  {a.provider === 'google' && <button className="btn sm" onClick={() => run(`a${a.id}`, () => api.refreshAliases(a.id), 'Aliases refreshed')}><RefreshCw size={14} /> Refresh aliases</button>}
                  {a.provider === 'google' && <a className="btn sm" href={`/api/mail/google/connect?email=${encodeURIComponent(a.google_email || '')}`}>Reconnect</a>}
                  <button className="btn sm" onClick={() => run(`p${a.id}`, () => api.updateAccount(a.id, { isActive: !a.is_active }))}><Power size={14} /> {a.is_active ? 'Turn off' : 'Turn on'}</button>
                  <button className="btn sm danger" onClick={() => confirm(`Remove “${a.label}”?`) && run(`d${a.id}`, () => api.deleteAccount(a.id), 'Mailbox removed')}><Trash2 size={14} /></button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
      {form && <SmtpForm initial={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); toast('Mailbox saved'); load(); }} />}
    </>
  );
}
