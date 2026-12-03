import { useEffect, useState, useCallback } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Users, UploadCloud, Briefcase, Building2, History, Settings as Cog, Radar, Play, Loader2 } from 'lucide-react';
import { api, timeAgo } from './api.js';
import Jobs from './pages/Jobs.jsx';
import Companies from './pages/Companies.jsx';
import Runs from './pages/Runs.jsx';
import Contacts from './pages/Contacts.jsx';
import ImportPage from './pages/Import.jsx';
import SettingsPage from './pages/Settings.jsx';

const NAV = [
  { to: '/', label: 'Jobs', icon: Briefcase },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/import', label: 'Import data', icon: UploadCloud },
  { to: '/runs', label: 'Scrape runs', icon: History },
  { to: '/settings', label: 'Settings', icon: Cog },
];

export default function App() {
  const location = useLocation();
  const [stats, setStats] = useState(null);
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
          {NAV.map(({ to, label, icon: Icon }) => (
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
          <div className="muted small">Next auto-scrape</div>
          <div className="small">{stats?.schedule ? <code>{stats.schedule}</code> : 'Disabled'}</div>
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
          <button className="btn primary" onClick={start} disabled={running}>
            {running ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
            {running ? 'Running…' : 'Run scrape now'}
          </button>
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
              <Route path="/runs" element={<Runs tick={tick} running={stats?.running} />} />
              <Route path="/settings" element={<SettingsPage onChange={refresh} />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
