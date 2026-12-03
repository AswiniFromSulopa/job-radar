import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { UploadCloud, FileSpreadsheet, Download, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { api } from '../api.js';

const TYPES = {
  jobs: {
    label: 'Jobs',
    hint: 'One row per job. Required: title, company. Optional: location, url, posted, source, salary, experience, job type, description, skills, website, recruiter name / title / email / phone / profile. Wide sheets are supported too: company columns (address, size, industry, phone, LinkedIn, about) and numbered “Recruiter 1 Name…” / “Decision Maker 1 Name…” groups.',
  },
  contacts: {
    label: 'Contacts (HR / decision makers)',
    hint: 'One row per person. Required: company and (name or email). Optional: title, phone, profile url, website. Role (recruiter / HR / decision maker) is detected from the title.',
  },
};

export default function ImportPage({ onDone }) {
  const [type, setType] = useState('jobs');
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const input = useRef();

  const upload = async (file) => {
    if (!file) return;
    setBusy(true); setErr(''); setResult(null);
    try {
      setResult(await api.importFile(file, type));
      onDone?.();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
    if (input.current) input.current.value = '';
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Import data</h1>
          <p className="muted">Upload JSON, Excel or CSV. Rows are stored alongside scraped data and shown in the tables.</p>
        </div>
      </div>
      <div className="stack">
        <div className="panel pad">
          <div className="seg" style={{ marginBottom: 14 }}>
            {Object.entries(TYPES).map(([k, v]) => (
              <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>
                {type === k && <motion.span layoutId="imp-seg" className="seg-pill" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                <span>{v.label}</span>
              </button>
            ))}
          </div>
          <p className="muted small">{TYPES[type].hint} Column names are matched flexibly (e.g. “Job Title”, “position”).</p>

          <motion.div
            className={'dropzone' + (drag ? ' drag' : '')}
            animate={{ scale: drag ? 1.015 : 1 }}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}
            onClick={() => input.current.click()}
          >
            <input ref={input} type="file" hidden accept=".json,.xlsx,.csv" onChange={(e) => upload(e.target.files[0])} />
            {busy ? <Loader2 size={30} className="spin" /> : <UploadCloud size={30} />}
            <b>{busy ? 'Importing…' : 'Drop a file here or click to browse'}</b>
            <span className="muted small"><FileSpreadsheet size={13} style={{ verticalAlign: -2 }} /> .json · .xlsx · .csv · up to 15 MB</span>
          </motion.div>

          <a className="btn sm" href={`/api/import/template/${type}`} style={{ marginTop: 14 }}>
            <Download size={14} /> Download CSV template
          </a>
        </div>

        <AnimatePresence>
          {err && (
            <motion.div className="panel pad notice err" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <AlertCircle size={18} /> {err}
            </motion.div>
          )}
          {result && (
            <motion.div className="panel pad" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <div className="row gap"><CheckCircle2 size={18} color="var(--green)" /> <b>Import finished</b></div>
              <div className="stats" style={{ margin: '14px 0 0' }}>
                <div className="stat"><div><div className="stat-value">{result.total}</div><div className="muted small">Rows read</div></div></div>
                <div className="stat"><div><div className="stat-value">{result.inserted}</div><div className="muted small">New</div></div></div>
                <div className="stat"><div><div className="stat-value">{result.updated}</div><div className="muted small">Already existed</div></div></div>
                <div className="stat"><div><div className="stat-value">{result.skipped}</div><div className="muted small">Skipped</div></div></div>
                {result.contacts != null && <div className="stat"><div><div className="stat-value">{result.contacts}</div><div className="muted small">Recruiter / decision-maker contacts</div></div></div>}
              </div>
              {result.errors.length > 0 && (
                <ul className="small muted" style={{ marginTop: 12 }}>{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>
              )}
              <p className="muted small">Jobs without a posted date are counted as first seen now, so they appear under “Last 24h”.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
