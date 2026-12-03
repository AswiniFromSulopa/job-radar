import { useEffect, useState } from 'react';
import { ExternalLink, Globe, Link2, Mail, MapPin, Phone, Search, User, Wallet, Clock, Users, Factory } from 'lucide-react';
import { api, timeAgo, sourceInfo } from '../api.js';
import { Avatar, SourceBadge, Skeleton } from './ui.jsx';

const Row = ({ icon: Icon, children }) =>
  children ? (
    <div className="kv">
      <Icon size={15} />
      <span>{children}</span>
    </div>
  ) : null;

export function CompanyBlock({ c, onOpenCompany }) {
  if (!c) return <p className="muted">No company details available.</p>;
  const socials = c.socials || {};
  return (
    <div className="card-block">
      <div className="row gap">
        <Avatar name={c.name} src={c.logo_url} size={42} />
        <div>
          <b className="link" onClick={() => onOpenCompany?.(c.id)}>{c.name}</b>
          <div className="muted small">{[c.industry, c.headquarters].filter(Boolean).join(' · ') || 'Not enriched yet'}</div>
        </div>
      </div>
      {c.description && <p className="desc-text">{c.description}</p>}
      <Row icon={Globe}>{c.website && <a href={c.website} target="_blank" rel="noreferrer">{c.website.replace(/^https?:\/\//, '')}</a>}</Row>
      <Row icon={Link2}>
        {(c.linkedin_url || socials.linkedin) && (
          <a href={c.linkedin_url || socials.linkedin} target="_blank" rel="noreferrer">LinkedIn company page</a>
        )}
      </Row>
      <Row icon={Users}>{c.size && `${c.size} employees`}</Row>
      <Row icon={Mail}>{c.emails?.length ? c.emails.map((e) => <a key={e} href={`mailto:${e}`} className="chip-link">{e}</a>) : null}</Row>
      <Row icon={Phone}>{c.phones?.join(', ')}</Row>
    </div>
  );
}

const ROLE_LABEL = { recruiter: 'Recruiter', hr: 'HR', decision_maker: 'Decision maker', other: 'Contact' };

export function ContactList({ contacts }) {
  if (!contacts?.length) return <p className="muted small">No contacts found yet.</p>;
  return (
    <div className="contacts">
      {contacts.map((c) => (
        <div key={c.id} className="contact">
          <Avatar name={c.name || c.email} size={34} />
          <div className="grow">
            <div className="row gap-s">
              <b>{c.name || 'HR / careers mailbox'}</b>
              <span className={'role ' + c.role}>{ROLE_LABEL[c.role]}</span>
            </div>
            {c.title && <div className="muted small">{c.title}</div>}
            <div className="small contact-lines">
              {c.email && <a href={`mailto:${c.email}`}><Mail size={12} /> {c.email}</a>}
              {c.email && c.email_status && <span className="muted">({c.email_status.replace(/_/g, ' ')})</span>}
              {c.phone && <a href={`tel:${c.phone}`}><Phone size={12} /> {c.phone}</a>}
              {c.profile_url && <a href={c.profile_url} target="_blank" rel="noreferrer"><Link2 size={12} /> Profile</a>}
            </div>
            <div className="muted small">via {c.source}{c.confidence != null ? ` · ${c.confidence}% confidence` : ''}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function FindContacts({ companyId, hasWebsite, onDone }) {
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState('');
  const [msg, setMsg] = useState([]);
  const run = async () => {
    setBusy(true);
    setMsg([]);
    try {
      if (!hasWebsite) await api.setWebsite(companyId, site);
      const r = await api.findContacts(companyId);
      setMsg([`Found ${r.website + r.hunter} new contact(s).`, ...r.notes]);
      onDone?.();
    } catch (e) {
      setMsg([e.message]);
    }
    setBusy(false);
  };
  return (
    <div className="find">
      {!hasWebsite && <input placeholder="Company website, e.g. acme.com" value={site} onChange={(e) => setSite(e.target.value)} />}
      <button className="btn sm" onClick={run} disabled={busy || (!hasWebsite && !site)}>
        <Search size={14} className={busy ? 'spin' : ''} /> {busy ? 'Searching…' : 'Find HR & decision makers'}
      </button>
      {msg.map((m, i) => <div key={i} className="muted small">{m}</div>)}
    </div>
  );
}

export function JobDetail({ id, onOpenCompany, onOpenJob }) {
  const [j, setJ] = useState(null);
  useEffect(() => {
    setJ(null);
    api.job(id).then(setJ).catch(() => setJ({ error: true }));
  }, [id]);
  if (!j) return <Skeleton rows={6} />;
  if (j.error) return <p className="muted">Could not load job.</p>;
  const src = sourceInfo(j.source);
  return (
    <div className="detail">
      <div className="row gap between">
        <SourceBadge source={j.source} />
        <a className="btn primary sm" href={j.url} target="_blank" rel="noreferrer">
          View on {src.label} <ExternalLink size={14} />
        </a>
      </div>
      <h2>{j.title}</h2>
      <div className="muted">{j.company_name}</div>

      <div className="kv-grid">
        <Row icon={MapPin}>{j.location}</Row>
        <Row icon={Clock}>{timeAgo(j.posted_at_effective)}{!j.posted_at && ' (first seen)'}</Row>
        <Row icon={Wallet}>{j.salary}</Row>
        <Row icon={Factory}>{[j.job_type, j.experience].filter(Boolean).join(' · ')}</Row>
      </div>

      {j.tags?.length > 0 && <div className="tags">{j.tags.slice(0, 12).map((t) => <span key={t} className="tag">{t}</span>)}</div>}

      <h4>Posted by</h4>
      {j.poster_name ? (
        <div className="card-block row gap">
          <Avatar name={j.poster_name} size={38} />
          <div>
            <b>{j.poster_name}</b>
            <div className="muted small">{j.poster_title}</div>
            {j.poster_profile_url && <a className="small" href={j.poster_profile_url} target="_blank" rel="noreferrer">View profile</a>}
          </div>
        </div>
      ) : (
        <p className="muted small"><User size={13} style={{ verticalAlign: -2 }} /> {src.label} did not publish a recruiter for this posting{j.contacts?.length ? ' – showing the company’s HR / decision makers instead.' : '.'}</p>
      )}

      <h4>HR &amp; decision makers</h4>
      <ContactList contacts={j.contacts} />
      {!j.contacts?.length && j.company && <FindContacts companyId={j.company.id} hasWebsite={!!j.company.website} onDone={() => api.job(id).then(setJ)} />}

      <h4>Company</h4>
      <CompanyBlock c={j.company} onOpenCompany={onOpenCompany} />

      {j.other_jobs?.length > 0 && (
        <>
          <h4>Other openings at this company</h4>
          <ul className="mini-list">
            {j.other_jobs.map((o) => (
              <li key={o.id} onClick={() => onOpenJob?.(o.id)}>
                <span>{o.title}</span>
                <span className="muted small">{timeAgo(o.posted_at)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {j.description && (
        <>
          <h4>Description</h4>
          <p className="desc-text pre">{j.description.slice(0, 4000)}</p>
        </>
      )}
    </div>
  );
}

export function CompanyDetail({ id, onOpenJob }) {
  const [c, setC] = useState(null);
  const load = () => api.company(id).then(setC).catch(() => setC({ error: true }));
  useEffect(() => {
    setC(null);
    load();
  }, [id]); // eslint-disable-line
  if (!c) return <Skeleton rows={5} />;
  if (c.error) return <p className="muted">Could not load company.</p>;
  return (
    <div className="detail">
      <CompanyBlock c={c} />
      <h4>HR &amp; decision makers ({c.contacts.length})</h4>
      <ContactList contacts={c.contacts} />
      <FindContacts companyId={c.id} hasWebsite={!!c.website} onDone={load} />
      <h4>Open positions ({c.jobs.length})</h4>
      <ul className="mini-list">
        {c.jobs.map((o) => (
          <li key={o.id} onClick={() => onOpenJob?.(o.id)}>
            <span>
              {o.title}
              <div className="muted small">{o.poster_name ? `Posted by ${o.poster_name}` : o.location}</div>
            </span>
            <span className="row gap">
              <SourceBadge source={o.source} />
              <span className="muted small">{timeAgo(o.posted_at)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
