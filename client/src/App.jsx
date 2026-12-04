import { useEffect, useState, useCallback } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Users, UploadCloud, Briefcase, Building2, History, Settings as Cog, Radar, Play, Loader2, Send, FileText, Mail, UserCog, LogOut, KeyRound, UserSearch, Search } from 'lucide-react';
import { api, timeAgo } from './api.js';
import { Avatar, Field, Modal, Toast, bindToast, toast } from './components/ui.jsx';
import { LoginPage, MeContext, useAuth } from './auth.jsx';
import Users_ from './pages/Users.jsx';
import CandidatesPage from './pages/CandidatesPage.jsx';
import Campaigns from './pages/Campaigns.jsx';
import Templates from './pages/Templates.jsx';
import Mailboxes from './pages/Mailboxes.jsx';
import Jobs from './pages/Jobs.jsx';
import Companies from './pages/Companies.jsx';
import Runs from './pages/Runs.jsx';
import Contacts from './pages/Contacts.jsx';
import ImportPage from './pages/Import.jsx';
import SettingsPage from './pages/Settings.jsx';
import JobSearch from './pages/JobSearch.jsx';

const NAV = [
  { to: '/', label: 'Jobs', icon: Briefcase },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/job-search', label: 'Job search', icon: Search },
  { to: '/candidates', label: 'Candidates', icon: UserSearch },
  { to: '/import', label: 'Import data', icon: UploadCloud },
  { to: '/runs', label: 'Scrape runs', icon: History, admin: true },
  { group: 'Email' },
  { to: '/campaigns', label: 'Campaigns', icon: Send },
  { to: '/templates', label: 'Templates', icon: FileText },
  { to: '/mailboxes', label: 'Mailboxes', icon: Mail, admin: true },
  { group: 'System', admin: true },
  { to: '/users', label: 'Team', icon: UserCog, admin: true },
  { to: '/settings', label: 'Settings', icon: Cog, admin: true },
];

function ChangePassword({ onClose }) {
  const [f, setF] = useState({ current: '', next: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api.changePassword(f); toast('Password changed. Other devices were signed out.'); onClose(); }
    catch (e) { toast(e.message, true); }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title="Change password"
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy || !f.current || !f.next}>Change password</button></>}>
      <Field label="Current password"><input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" /></Field>
      <Field label="New password" hint="At least 8 characters"><input type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} autoComplete="new-password" /></Field>
    </Modal>
  );
}

function Shell({ me, onSignOut }) {
  const admin = me.role === 'admin';
  const [pw, setPw] = useState(false);
  const location = useLocation();
  const [stats, setStats] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  useEffect(() => { bindToast(setToastMsg); }, []);
  useEffect(() => { if (!toastMsg) return; const t = setTimeout(() => setToastMsg(null), 4000); return () => clearTimeout(t); }, [toastMsg]);
  const [tick, setTick] = useState(0); // bump to make pages reload after a run finishes

  const refresh = useCallback(() => api.stats().then(setStats).catch(() => {}), []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, stats?.running ? 3000 : 20000);
    return () => clearInterval(t);
  }, [refresh, stats?.running]);

  // When a run transitions running -> idle, reload page data.
  const running = !!stats?.running;
  const [wasRunning, setWasRunning] = useState(false);
  useEffect(() => {
    if (wasRunning && !running) setTick((n) => n + 1);
    setWasRunning(running);
  }, [running]); // eslint-disable-line

  const start = async () => {
    try {
      await api.startRun();
      refresh();
    } catch (e) {
      alert(e.message);
    }
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Radar size={18} /></span>
          <div>
            <b>JobRadar</b>
            <small>Sales intelligence</small>
          </div>
        </div>
        <nav>
          {NAV.filter((n) => admin || !n.admin).map(({ to, label, icon: Icon, group }) => group ? <div key={group} className="nav-sep">{group}</div> : (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}>
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
                  <Icon size={17} />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          {admin && <><div className="muted small">Next auto-scrape</div>
          <div className="small">{stats?.schedule ? <code>{stats.schedule}</code> : 'Disabled'}</div></>}
          <div className="me" style={{ padding: '10px 0 0', marginTop: admin ? 10 : 0 }}>
            <Avatar name={me.name} size={30} />
            <div className="who"><b>{me.name}</b><small><span className={'role-chip ' + me.role}>{me.role}</span></small></div>
            <button className="icon-btn" title="Change password" onClick={() => setPw(true)}><KeyRound size={15} /></button>
            <button className="icon-btn" title="Sign out" onClick={onSignOut}><LogOut size={15} /></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="muted small">
            {running
              ? 'Scraping in progress…'
              : stats?.lastRun
              ? `Last run ${timeAgo(stats.lastRun.finished_at || stats.lastRun.started_at)} · ${stats.lastRun.total_new} new jobs`
              : 'No runs yet'}
          </div>
          {admin && (
            <button className="btn primary" onClick={start} disabled={running}>
              {running ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
              {running ? 'Running…' : 'Run scrape now'}
            </button>
          )}
        </header>
        <AnimatePresence mode="wait">
          <motion.div
            key={location.pathname}
            className="page"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <Routes location={location}>
              <Route path="/" element={<Jobs stats={stats} tick={tick} />} />
              <Route path="/companies" element={<Companies tick={tick} />} />
              <Route path="/contacts" element={<Contacts tick={tick} />} />
              <Route path="/import" element={<ImportPage onDone={() => { setTick((n) => n + 1); refresh(); }} />} />
              <Route path="/runs" element={admin ? <Runs tick={tick} running={stats?.running} /> : <Navigate to="/" replace />} />
              <Route path="/job-search" element={<JobSearch />} />
              <Route path="/candidates" element={<CandidatesPage />} />
              <Route path="/campaigns" element={<Campaigns />} />
              <Route path="/templates" element={<Templates />} />
              <Route path="/mailboxes" element={admin ? <Mailboxes /> : <Navigate to="/" replace />} />
              <Route path="/users" element={admin ? <Users_ /> : <Navigate to="/" replace />} />
              <Route path="/settings" element={admin ? <SettingsPage onChange={refresh} /> : <Navigate to="/" replace />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </main>
      <Toast toast={toastMsg} />
      {pw && <ChangePassword onClose={() => setPw(false)} />}
    </div>
  );
}

export default function App() {
  const [{ loading, me, needsSetup }, setMe] = useAuth();
  if (loading) return null;
  if (!me) return <LoginPage needsSetup={needsSetup} onDone={setMe} />;
  const signOut = async () => { await api.logout().catch(() => {}); setMe(null); window.location.assign('/'); };
  return (
    <MeContext.Provider value={me}>
      <Shell me={me} onSignOut={signOut} />
    </MeContext.Provider>
  );
}
