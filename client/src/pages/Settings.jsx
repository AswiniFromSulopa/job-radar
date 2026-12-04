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
  const [sKey, setSKey] = useState('');
  const [gKey, setGKey] = useState('');
  const [gCx, setGCx] = useState('');
  const [or, setOr] = useState('');
  const [rr, setRr] = useState('');
  const [sh, setSh] = useState('');
  const [models, setModels] = useState([]);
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
        indiaOnly: s.indiaOnly, ...(hunter.trim() ? { hunterApiKey: hunter.trim() } : {}), ...(sKey.trim() ? { serperApiKey: sKey.trim() } : {}), searchProvider: s.searchProvider || 'serper', ...(gKey.trim() ? { googleSearchKey: gKey.trim() } : {}), ...(gCx.trim() ? { googleSearchCx: gCx.trim() } : {}), openrouterModel: s.openrouterModel, rocketreachLookups: Number(s.rocketreachLookups) || 3, signalhireMonthlyLimit: Number(s.signalhireMonthlyLimit) || 2000, publicBaseUrl: (s.publicBaseUrl || '').trim(),
        ...(or.trim() ? { openrouterApiKey: or.trim() } : {}), ...(rr.trim() ? { rocketreachApiKey: rr.trim() } : {}), ...(sh.trim() ? { signalhireApiKey: sh.trim() } : {}),
        maxAgeHours: Number(s.maxAgeHours) || 24, maxPages: Number(s.maxPages) || 2, sources: s.sources,
      });
      setS({ ...s, ...next });
      setHunter(''); setOr(''); setRr(''); setSh(''); setSKey(''); setGKey(''); setGCx('');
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

        <section className="panel pad">
          <h3>Candidate search</h3>
          <p className="muted small">
            Finds candidates whose <b>public</b> LinkedIn profile text says “open to work” through a search API. It only reads the title and snippet the API returns;
            it never opens or logs in to LinkedIn. <b>Serper</b> (serper.dev) is the simplest: one key, 2,500 free searches on sign-up. Google’s own Programmable Search
            also works (100 free a day): create an engine limited to <code>linkedin.com/in/*</code>, then paste its ID and a Custom Search API key.
          </p>
          <label>Use
            <select value={s.searchProvider || 'serper'} onChange={(e) => setS({ ...s, searchProvider: e.target.value })}>
              <option value="serper">Serper.dev</option><option value="google">Google Programmable Search</option>
            </select>
          </label>
          <label>Serper API key {s.hasSerperKey && <small>(a key is saved – enter a new one to replace it)</small>}
            <input type="password" autoComplete="off" value={sKey} onChange={(e) => setSKey(e.target.value)} placeholder={s.hasSerperKey ? '••••••••' : 'Paste Serper key'} />
          </label>
          <label>Search engine ID (cx) {s.googleSearchCx && <small>(saved: {s.googleSearchCx})</small>}
            <input autoComplete="off" value={gCx} onChange={(e) => setGCx(e.target.value)} placeholder={s.googleSearchCx || 'e.g. 0123456789abcdef:xyz'} />
          </label>
          <label>API key {s.hasGoogleKey && <small>(a key is saved – enter a new one to replace it)</small>}
            <input type="password" autoComplete="off" value={gKey} onChange={(e) => setGKey(e.target.value)} placeholder={s.hasGoogleKey ? '••••••••' : 'Paste key'} />
          </label>
        </section>

        <section className="panel pad">
          <h3>Lead status (hot / warm / nurture / cold)</h3>
          <p className="muted small">
            Every job gets an automatic score from freshness, open roles and how reachable the company is. Optionally, an AI model on <b>OpenRouter</b> can grade leads too;
            free models (ending in <code>:free</code>) cost nothing but are rate limited. Only job and company facts are sent, never contact details.
          </p>
          <label>OpenRouter API key {s.hasOpenrouterKey && <small>(a key is saved – enter a new one to replace it)</small>}
            <input type="password" autoComplete="off" value={or} onChange={(e) => setOr(e.target.value)} placeholder={s.hasOpenrouterKey ? '••••••••' : 'sk-or-…'} />
          </label>
          <label>Model
            <input list="or-models" value={s.openrouterModel || ''} onChange={(e) => setS({ ...s, openrouterModel: e.target.value })} placeholder="meta-llama/llama-3.3-70b-instruct:free" />
            <datalist id="or-models">{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
          </label>
          <button className="btn sm" type="button" onClick={async () => { try { setModels(await api.leadModels()); } catch (e) { setErr(e.message); } }}>
            {models.length ? `${models.length} free models loaded – click the box above to pick` : 'Load free models from OpenRouter'}
          </button>
        </section>

        <section className="panel pad">
          <h3>Contact data providers</h3>
          <p className="muted small">
            Order used for a company: its own website (free) → Hunter.io → <b>RocketReach</b> (on the “Deep lookup” button) → <b>SignalHire</b> (per person, on the “Reveal” button, as a last resort).
            Credits are only spent when someone clicks.
          </p>
          <label>RocketReach API key {s.hasRocketreachKey && <small>(a key is saved – enter a new one to replace it)</small>}
            <input type="password" autoComplete="off" value={rr} onChange={(e) => setRr(e.target.value)} placeholder={s.hasRocketreachKey ? '••••••••' : 'Paste key'} />
          </label>
          <label>People revealed per Deep lookup <small>(each one uses a RocketReach lookup credit)</small>
            <input type="number" min="0" max="10" value={s.rocketreachLookups} onChange={(e) => setS({ ...s, rocketreachLookups: e.target.value })} />
          </label>
          <label>SignalHire API key {s.hasSignalhireKey && <small>(a key is saved – enter a new one to replace it)</small>}
            <input type="password" autoComplete="off" value={sh} onChange={(e) => setSh(e.target.value)} placeholder={s.hasSignalhireKey ? '••••••••' : 'Paste key'} />
          </label>
          <label>SignalHire monthly credit limit
            <input type="number" value={s.signalhireMonthlyLimit} onChange={(e) => setS({ ...s, signalhireMonthlyLimit: e.target.value })} />
          </label>
          <label>Public app URL <small>(https; needed because SignalHire sends its result to your server)</small>
            <input value={s.publicBaseUrl || ''} onChange={(e) => setS({ ...s, publicBaseUrl: e.target.value })} placeholder="https://jobradar.yourcompany.com or your tunnel URL" />
          </label>
          <p className="muted small">SignalHire’s callback address will be <code>{(s.publicBaseUrl || 'https://…').replace(/\/+$/, '')}/api/provider-callbacks/signalhire/…</code>. On a laptop, a tunnel (Cloudflare Tunnel, ngrok) pointed at port 4100 gives you that URL.</p>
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
