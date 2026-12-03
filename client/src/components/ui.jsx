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

export function Drawer({ open, onClose, children, title }) {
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
            className="drawer"
            initial={{ x: 480 }}
            animate={{ x: 0 }}
            exit={{ x: 480 }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
          >
            <div className="drawer-head">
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
