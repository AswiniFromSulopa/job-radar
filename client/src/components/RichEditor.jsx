import { useEffect, useRef, useState } from 'react';
import { Bold, Italic, Link2, List, ListOrdered, Underline } from 'lucide-react';
import { Field, Modal } from './ui.jsx';

const TOOLS = [
  ['bold', Bold, 'Bold'], ['italic', Italic, 'Italic'], ['underline', Underline, 'Underline'],
  ['insertUnorderedList', List, 'Bulleted list'], ['insertOrderedList', ListOrdered, 'Numbered list'],
];

// Small contentEditable editor. `variables` are [key, label] pairs that insert {{key}} placeholders.
export default function RichEditor({ initialHtml, onChange, variables = [] }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.innerHTML = initialHtml || ''; }, []); // eslint-disable-line

  const exec = (cmd, value) => {
    ref.current?.focus();
    document.execCommand(cmd, false, value);
    if (ref.current) onChange(ref.current.innerHTML);
  };

  // The link box steals focus, so remember the selection and restore it before linking.
  const [url, setUrl] = useState(null);
  const saved = useRef(null);
  const valid = url !== null && /^(https?:\/\/|mailto:)\S+$/i.test(url.trim());
  const openLink = () => {
    const sel = window.getSelection();
    saved.current = sel && sel.rangeCount && ref.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setUrl('https://');
  };
  const applyLink = () => {
    if (!valid) return;
    ref.current?.focus();
    const sel = window.getSelection();
    if (saved.current && sel) { sel.removeAllRanges(); sel.addRange(saved.current); }
    exec('createLink', url.trim());
    setUrl(null);
  };

  return (
    <div className="editor">
      <div className="editor-bar">
        {TOOLS.map(([cmd, Icon, label]) => (
          <button key={cmd} type="button" title={label} onMouseDown={(e) => { e.preventDefault(); exec(cmd); }}><Icon size={15} /></button>
        ))}
        <button type="button" title="Insert link" onMouseDown={(e) => { e.preventDefault(); openLink(); }}><Link2 size={15} /></button>
        <span className="muted small" style={{ margin: '0 4px 0 8px' }}>Insert:</span>
        {variables.map(([k, label]) => (
          <button key={k} type="button" className="var" title={label} onMouseDown={(e) => { e.preventDefault(); exec('insertText', `{{${k}}}`); }}>{k}</button>
        ))}
      </div>
      <div
        ref={ref}
        className="editor-surface"
        contentEditable
        suppressContentEditableWarning
        data-placeholder="Write your email… use the buttons above to add {{firstName}}, {{company}}, {{jobTitle}} and more."
        onInput={(e) => onChange(e.currentTarget.innerHTML)}
        onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }}
      />
      <Modal
        open={url !== null}
        onClose={() => setUrl(null)}
        title="Add link"
        footer={<><button className="btn" onClick={() => setUrl(null)}>Cancel</button><button className="btn primary" onClick={applyLink} disabled={!valid}>Add link</button></>}
      >
        <Field label="Link address" hint={url && !valid ? 'Enter a full address starting with https://, http:// or mailto:' : 'Select some text first to turn it into a link.'}>
          <input autoFocus value={url ?? ''} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyLink()} placeholder="https://example.com" />
        </Field>
      </Modal>
    </div>
  );
}
