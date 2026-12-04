import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { sourceInfo } from '../api.js';

export function SourceBadge({ source }) {
  const s = sourceInfo(source);
  return (
    <span className="badge" style={{ '--c': s.color }}>
      <i /> {s.label}
    </span>
  );
}

export function Avatar({ name, src, size = 32 }) {
  const initials = (name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {src ? (
        <img src={src} alt="" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />
      ) : null}
      <b>{initials}</b>
    </span>
  );
}

export function Drawer({ open, onClose, children, title, wide, bare }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            className={'drawer' + (wide ? ' wide' : '')}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
          >
            <div className={'drawer-head' + (bare ? ' bare' : '')}>
              <h3>{title}</h3>
              <button className="icon-btn" onClick={onClose}><X size={18} /></button>
            </div>
            <div className="drawer-body">{children}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export function Empty({ icon: Icon, title, hint }) {
  return (
    <div className="empty">
      {Icon && <Icon size={28} />}
      <b>{title}</b>
      {hint && <span className="muted">{hint}</span>}
    </div>
  );
}

export function Pager({ page, total, pageSize, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span className="muted small">
        {total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}` : '0 results'}
      </span>
      <div>
        <button className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

export const Skeleton = ({ rows = 8 }) => (
  <div className="skeleton-list">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="skeleton" style={{ animationDelay: `${i * 70}ms` }} />
    ))}
  </div>
);

export function Modal({ open, onClose, title, children, footer, wide }) {
  useEffect(() => {
    if (!open) return;
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="modal-wrap">
          <motion.div className="modal-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div className={'modal' + (wide ? ' wide' : '')} initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }} transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
            <div className="modal-head">
              <h3>{title}</h3>
              <button className="icon-btn" onClick={onClose}><X size={18} /></button>
            </div>
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export const Field = ({ label, hint, children }) => (
  <div className="field">
    {label && <span className="lbl">{label}</span>}
    {children}
    {hint && <span className="hint">{hint}</span>}
  </div>
);

export function Toast({ toast }) {
  return (
    <AnimatePresence>
      {toast && (
        <motion.div key={toast.id} className={'toast' + (toast.error ? ' err' : '')} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
          {toast.msg}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

let toastSetter = null;
export const bindToast = (fn) => { toastSetter = fn; };
export const toast = (msg, error = false) => toastSetter?.({ id: Date.now(), msg, error });

export const LEADS = { hot: 'Hot', warm: 'Warm', nurture: 'Nurture', cold: 'Cold' };
export function LeadBadge({ status, score, reason, method }) {
  if (!status) return <span className="muted small">—</span>;
  const how = method === 'ai' ? 'AI graded' : method === 'manual' ? 'Set manually' : 'Auto score';
  return <span className={'lead ' + status} title={`${how}${score != null ? ` · ${score}/100` : ''}${reason ? ` — ${reason}` : ''}`}>{LEADS[status]}{score != null && <i>{score}</i>}</span>;
}
