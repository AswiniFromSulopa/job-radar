import { useEffect, useState } from 'react';
import { Plus, Trash2, Save, Check } from 'lucide-react';
import { api } from '../api.js';
import { Skeleton } from '../components/ui.jsx';

const toList = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

export default function SettingsPage({ onChange }) {
  const [s, setS] = useState(null);
  const [kw, setKw] = useState('');
  const [loc, setLoc] = useState('');
  const [hunter, setHunter] = useState('');
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState('');
  const [sources, setSources] = useState([]);
  const [form, setForm] = useState({ name: '', url: '', item: '', title: '', link: '', location: '' });

  const load = async () => {
    const [st, so] = await Promise.all([api.settings(), api.sources()]);
    setS(st); setKw(st.keywords.join(', ')); setLoc(st.locations.join(', ')); setSources(so);
  };
  useEffect(() => { load(); }, []);

  if (!s) return <Skeleton rows={5} />;

  const save = async () => {
    setErr('');
    try {
      const next = await api.saveSettings({
        keywords: toList(kw), locations: toList(loc), schedule: s.schedule, scheduleEnabled: s.scheduleEnabled,
        indiaOnly: s.indiaOnly, ...(hunter.trim() ? { hunterApiKey: hunter.trim() } : {}), maxAgeHours: Number(s.maxAgeHours) || 24, maxPages: Number(s.maxPages) || 2, sources: s.sources,
      });
      setS({ ...s, ...next });
      setHunter('');
      setSaved(true); setTimeout(() => setSaved(false), 1800); onChange?.();
    } catch (e) { setErr(e.message); }
  };

  const addSource = async () => {
    setErr('');
    try {
      const selectors = form.item && form.title ? { item: form.item, title: form.title, link: form.link, location: form.location } : null;
      await api.addSource({ name: form.name, url: form.url, selectors });
      setForm({ name: '', url: '', item: '', title: '', link: '', location: '' });
      setSources(await api.sources());
    } catch (e) { setErr(e.message); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Settings</h1><p className="muted">Control what gets scraped and when.</p></div></div>
      <div className="stack">
        <section className="panel pad">
          <h3>Search</h3>
          <div className="form-grid">
            <label>Keywords <small>(comma separated)</small>
              <input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="sales executive, business development" />
            </label>
            <label>Locations <small>(comma separated)</small>
              <input value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="India, Bengaluru" />
            </label>
            <label className="toggle-row">
              <input type="checkbox" checked={s.indiaOnly} onChange={(e) => setS({ ...s, indiaOnly: e.target.checked })} />
              India jobs only
            </label>
            <label>Max job age (hours)
              <input type="number" value={s.maxAgeHours} onChange={(e) => setS({ ...s, maxAgeHours: e.target.value })} />
            </label>
            <label>Pages per search
              <input type="number" min="1" max="10" value={s.maxPages} onChange={(e) => setS({ ...s, maxPages: e.target.value })} />
            </label>
          </div>
        </section>

        <section className="panel pad">
          <h3>Daily schedule</h3>
          <div className="form-grid">
            <label>Cron expression <small>(server time; default 08:00 daily)</small>
              <input value={s.schedule} onChange={(e) => setS({ ...s, schedule: e.target.value })} />
            </label>
            <label className="toggle-row">
              <input type="checkbox" checked={s.scheduleEnabled} onChange={(e) => setS({ ...s, scheduleEnabled: e.target.checked })} />
              Run automatically
            </label>
          </div>
        </section>

        <section className="panel pad">
          <h3>Platforms</h3>
          <div className="source-grid">
            {s.availableSources.map((a) => (
              <label key={a.id} className="toggle-row">
                <input type="checkbox" checked={!!s.sources[a.id]} onChange={(e) => setS({ ...s, sources: { ...s.sources, [a.id]: e.target.checked } })} />
                {a.name}
              </label>
            ))}
          </div>
          <p className="muted small">Naukri and Indeed actively block automated requests and may report as blocked in the run log.</p>
        </section>

        <section className="panel pad">
          <h3>Decision-maker lookup (Hunter.io)</h3>
          <p className="muted small">
            Optional. A free Hunter.io API key (25 searches/month) adds named HR and leadership contacts with email and phone where available.
            Without it, the app still collects HR/careers mailboxes and leadership names published on each company’s own website.
          </p>
          <label>API key {s.hasHunterKey && <small>(a key is saved – enter a new one to replace it)</small>}
            <input type="password" autoComplete="off" value={hunter} onChange={(e) => setHunter(e.target.value)} placeholder={s.hasHunterKey ? '••••••••' : 'Paste key'} />
          </label>
        </section>

        <div className="row gap">
          <button className="btn primary" onClick={save}>{saved ? <Check size={16} /> : <Save size={16} />} {saved ? 'Saved' : 'Save settings'}</button>
          {err && <span style={{ color: 'var(--red)' }} className="small">{err}</span>}
        </div>

        <section className="panel pad">
          <h3>Company career websites</h3>
          <p className="muted small">Pages that publish schema.org <code>JobPosting</code> data work with just a URL. For others, add CSS selectors.</p>
          <div className="form-grid">
            <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Acme Careers" /></label>
            <label>Careers URL<input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://acme.com/careers" /></label>
            <label>Item selector <small>(optional)</small><input value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} placeholder=".job-row" /></label>
            <label>Title selector<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="h3" /></label>
            <label>Link selector<input value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} placeholder="a" /></label>
            <label>Location selector<input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder=".location" /></label>
          </div>
          <button className="btn" onClick={addSource}><Plus size={16} /> Add website</button>
          <div className="list">
            {sources.map((w) => (
              <div key={w.id} className="list-row">
                <div className="grow"><b>{w.name}</b><div className="muted small">{w.url}</div></div>
                <label className="toggle-row">
                  <input type="checkbox" checked={w.enabled} onChange={async (e) => { await api.toggleSource(w.id, e.target.checked); setSources(await api.sources()); }} /> Enabled
                </label>
                <button className="icon-btn" onClick={async () => { await api.deleteSource(w.id); setSources(await api.sources()); }}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
