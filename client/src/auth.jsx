import { createContext, useContext, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Radar, Loader2 } from 'lucide-react';
import { api } from './api.js';
import { Field } from './components/ui.jsx';

export const MeContext = createContext(null);
export const useMe = () => useContext(MeContext);

// Sign-in screen. On a brand-new install it becomes "create the first admin".
export function LoginPage({ needsSetup, onDone }) {
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { onDone(needsSetup ? await api.setup(f) : await api.login({ email: f.email, password: f.password })); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <div className="auth-wrap">
      <motion.form className="auth-card" onSubmit={submit} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
        <div className="brand">
          <span className="brand-mark"><Radar size={18} /></span>
          <div><b>JobRadar</b><small>Sales intelligence</small></div>
        </div>
        <div>
          <h2 style={{ margin: 0 }}>{needsSetup ? 'Create the admin account' : 'Sign in'}</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>{needsSetup ? 'This is the first run. The admin can add the sales team afterwards.' : 'Use the email and password your admin gave you.'}</p>
        </div>
        {needsSetup && <Field label="Your name"><input value={f.name} onChange={set('name')} autoFocus /></Field>}
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} autoFocus={!needsSetup} autoComplete="username" /></Field>
        <Field label="Password" hint={needsSetup ? 'At least 8 characters' : undefined}><input type="password" value={f.password} onChange={set('password')} autoComplete={needsSetup ? 'new-password' : 'current-password'} /></Field>
        {err && <div className="notice err"><span>{err}</span></div>}
        <button className="btn primary" disabled={busy} style={{ justifyContent: 'center' }}>
          {busy && <Loader2 size={16} className="spin" />} {needsSetup ? 'Create admin & continue' : 'Sign in'}
        </button>
      </motion.form>
    </div>
  );
}

// Loads the signed-in user and shows the sign-in screen when there is none.
export function useAuth() {
  const [state, setState] = useState({ loading: true, me: null, needsSetup: false });
  useEffect(() => {
    api.me().then((me) => setState({ loading: false, me, needsSetup: false }))
      .catch(() => api.authStatus().then((s) => setState({ loading: false, me: null, needsSetup: s.needsSetup })).catch(() => setState({ loading: false, me: null, needsSetup: false })));
    const out = () => setState((s) => ({ ...s, me: null }));
    window.addEventListener('jr-unauthorized', out);
    return () => window.removeEventListener('jr-unauthorized', out);
  }, []);
  return [state, (me) => setState({ loading: false, me, needsSetup: false })];
}
