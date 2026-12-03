import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { api, timeAgo } from '../api.js';
import { Skeleton } from '../components/ui.jsx';

export default function Runs({ tick, running }) {
  const [runs, setRuns] = useState(null);
  useEffect(() => { api.runs().then(setRuns); }, [tick, running?.runId]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => api.runs().then(setRuns), 4000);
    return () => clearInterval(t);
  }, [running]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Scrape runs</h1>
          <p className="muted">Every run, what each platform returned, and which ones were blocked.</p>
        </div>
      </div>
      {!runs ? <Skeleton rows={4} /> : (
        <div className="stack">
          {running && (
            <div className="panel pad">
              <div className="row gap"><Loader2 className="spin" size={16} /> <b>Run #{running.runId} in progress</b></div>
              <div className="source-grid">
                {Object.entries(running.progress).map(([k, v]) => (
                  <span key={k} className={'pill ' + v}>{k}: {v}</span>
                ))}
              </div>
            </div>
          )}
          {runs.map((r, i) => (
            <motion.div key={r.id} className="panel pad" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
              <div className="row gap between">
                <div className="row gap">
                  <b>Run #{r.id}</b>
                  <span className={'pill ' + (r.status === 'completed' ? 'ok' : r.status === 'running' ? 'running' : 'error')}>{r.status}</span>
                  <span className="muted small">{r.trigger}</span>
                </div>
                <span className="muted small">{timeAgo(r.started_at)} · {r.total_found} kept · {r.total_new} new</span>
              </div>
              <div className="source-grid">
                {Object.entries(r.details || {}).filter(([k]) => k !== 'enrichment' && k !== 'error').map(([k, d]) => (
                  <div key={k} className="source-result">
                    {d.status === 'ok' ? <CheckCircle2 size={15} color="var(--green)" /> : <XCircle size={15} color="var(--red)" />}
                    <div>
                      <b>{d.label}</b>
                      <div className="muted small">
                        {d.status === 'ok' ? `${d.kept} of ${d.fetched} within window · ${d.new} new` : d.error}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          ))}
          {!runs.length && !running && <p className="muted">No runs yet. Use “Run scrape now”.</p>}
        </div>
      )}
    </>
  );
}
