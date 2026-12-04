import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { FileText, Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { api, timeAgo } from '../api.js';
import { Empty, Field, Modal, Skeleton, toast } from '../components/ui.jsx';
import RichEditor from '../components/RichEditor.jsx';

const STARTER = `<p>Hi {{firstName|there}},</p><p>I noticed {{company}} is hiring for <b>{{jobTitle|new roles}}</b>. We help teams like yours hire faster — happy to share how.</p><p>Would you be open to a quick call this week?</p><p>Best regards</p>`;

function TemplateModal({ initial, variables, onClose, onSaved }) {
  const [name, setName] = useState(initial?.name || '');
  const [subject, setSubject] = useState(initial?.subject || '');
  const [body, setBody] = useState(initial?.body_html || STARTER);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => api.preview({ subject, bodyHtml: body }).then(setPreview).catch(() => {}), 400);
    return () => clearTimeout(t);
  }, [subject, body]);

  const save = async () => {
    setBusy(true);
    try { onSaved(await api.saveTemplate({ id: initial?.id, name, subject, bodyHtml: body })); }
    catch (e) { toast(e.message, true); }
    setBusy(false);
  };

  return (
    <Modal open wide onClose={onClose} title={initial ? 'Edit template' : 'New template'}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy}>{busy && <Loader2 size={15} className="spin" />} Save template</button></>}>
      <Field label="Template name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hiring outreach – HR" /></Field>
      <Field label="Subject" hint="You can use placeholders here too, e.g. “Hiring {{jobTitle}} at {{company}}?”"><input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
      <Field label="Message" hint="{{jobTitle|fallback}} uses the fallback when a contact's company has no job on record.">
        <RichEditor initialHtml={body} onChange={setBody} variables={variables} />
      </Field>
      {preview && (
        <div className="mail-preview">
          <div className="subj"><span className="muted small">Preview{preview.to ? ` (for ${preview.to})` : ' (sample data)'} · </span><b>{preview.subject}</b></div>
          <div className="body" dangerouslySetInnerHTML={{ __html: preview.html }} />
        </div>
      )}
    </Modal>
  );
}

export default function Templates() {
  const [list, setList] = useState(null);
  const [variables, setVariables] = useState([]);
  const [edit, setEdit] = useState(null); // null | 'new' | template
  const load = () => api.templates().then(setList);
  useEffect(() => { load(); api.mailConfig().then((c) => setVariables(c.variables)); }, []);

  const del = async (t) => {
    if (!confirm(`Delete template “${t.name}”?`)) return;
    try { await api.deleteTemplate(t.id); load(); } catch (e) { toast(e.message, true); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Templates</h1>
          <p className="muted">Reusable emails with placeholders like <code>{'{{firstName}}'}</code>, <code>{'{{company}}'}</code> and <code>{'{{jobTitle}}'}</code>.</p>
        </div>
        <button className="btn primary" onClick={() => setEdit('new')}><Plus size={16} /> New template</button>
      </div>
      {!list ? <Skeleton rows={3} /> : !list.length ? (
        <div className="panel"><Empty icon={FileText} title="No templates yet" hint="Create one to start sending." /></div>
      ) : (
        <div className="cards">
          {list.map((t, i) => (
            <motion.div key={t.id} className="card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
              <div className="between"><h3>{t.name}</h3><span className="muted small">{t.author ? `${t.author} · ` : ''}{timeAgo(t.updated_at)}</span></div>
              <div><span className="muted small">Subject</span><div>{t.subject}</div></div>
              <div className="muted small" style={{ maxHeight: 60, overflow: 'hidden' }}>{t.body_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 180)}…</div>
              {t.can_edit ? (
                <div className="row gap" style={{ display: 'flex', gap: 8 }}>
                  <button className="btn sm" onClick={() => setEdit(t)}><Pencil size={14} /> Edit</button>
                  <button className="btn sm danger" onClick={() => del(t)}><Trash2 size={14} /></button>
                </div>
              ) : <span className="muted small">Only {t.author || 'its author'} or an admin can edit</span>}
            </motion.div>
          ))}
        </div>
      )}
      {edit && <TemplateModal initial={edit === 'new' ? null : edit} variables={variables} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast('Template saved'); load(); }} />}
    </>
  );
}
