import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Send, ExternalLink, Globe, Link2, Mail, MapPin, Phone, Search, User, Wallet, Clock, Users, Factory, Loader2, Sparkles } from 'lucide-react';
import { api, timeAgo, sourceInfo } from '../api.js';
import { Avatar, LeadBadge, LEADS, SourceBadge, Skeleton, toast } from './ui.jsx';
import SendModal from './SendModal.jsx';
import { JobCandidates } from './Candidates.jsx';
import { applyInstructions, emailsIn, parseDescription } from './jobText.js';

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


let statusCache = null;
const providerStatus = () => (statusCache && Date.now() - statusCache.t < 30000 ? statusCache.p : (statusCache = { t: Date.now(), p: api.providerStatus().catch(() => null) }).p);
function useProviders() {
  const [st, setSt] = useState(null);
  useEffect(() => { providerStatus().then(setSt); }, []);
  return st;
}

// Fallback lookup: spends 1 SignalHire credit for one person, answer arrives a little later.
function RevealButton({ contactId, jobId, label = 'Reveal email & phone', onDone }) {
  const st = useProviders();
  const [state, setState] = useState('idle'); // idle | busy | waiting | done | none
  if (!st?.signalhire?.configured) return null;
  const click = async () => {
    setState('busy');
    try {
      const r = await api.signalhireReveal(contactId ? { contactId } : { jobId });
      setState('waiting');
      for (let i = 0; i < 45; i++) {
        await new Promise((res) => setTimeout(res, 4000));
        const q = await api.providerRequest(r.requestId);
        if (q.status === 'done') { setState('done'); statusCache = null; onDone?.(); return; }
        if (q.status !== 'pending') { setState('none'); toast(q.note === 'not_found' || q.status === 'not_found' ? 'SignalHire has no contact details for this person.' : `SignalHire: ${q.note || q.status}`, true); return; }
      }
      setState('idle'); toast('Still waiting for SignalHire. It will fill in automatically when it replies; reopen this job later.');
    } catch (e) { setState('idle'); toast(e.message, true); }
  };
  if (state === 'done') return <span className="status completed">Revealed</span>;
  if (state === 'none') return <span className="muted small">Not found</span>;
  return (
    <button className="btn sm" onClick={click} disabled={state !== 'idle'} title={`Uses 1 SignalHire credit (${st.signalhire.used}/${st.signalhire.limit} used this month)`}>
      {state === 'idle' ? <Search size={13} /> : <Loader2 size={13} className="spin" />} {state === 'waiting' ? 'Waiting for SignalHire…' : label}
    </button>
  );
}

export function ContactList({ contacts, onChanged }) {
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
            {c.profile_url && (!c.email || !c.phone) && <div style={{ marginTop: 6 }}><RevealButton contactId={c.id} onDone={onChanged} label={c.email ? 'Reveal phone' : 'Reveal email & phone'} /></div>}
          </div>
        </div>
      ))}
    </div>
  );
}

export function FindContacts({ companyId, jobId, hasWebsite, onDone }) {
  const st = useProviders();
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState('');
  const [msg, setMsg] = useState([]);
  const run = async (paid = false) => {
    setBusy(paid ? 'paid' : true);
    setMsg([]);
    try {
      if (!hasWebsite && site) await api.setWebsite(companyId, site);
      const r = await api.findContacts(companyId, { paid, jobId });
      setMsg([`Found ${r.website + r.hunter + (r.rocketreach || 0)} new contact(s).`, ...r.notes]);
      onDone?.();
    } catch (e) {
      setMsg([e.message]);
    }
    setBusy(false);
  };
  return (
    <div className="find">
      {!hasWebsite && <input placeholder="Company website, e.g. acme.com" value={site} onChange={(e) => setSite(e.target.value)} />}
      <div className="row gap" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" onClick={() => run(false)} disabled={!!busy || (!hasWebsite && !site)} title="Free: company website + Hunter.io">
          <Search size={14} className={busy === true ? 'spin' : ''} /> {busy === true ? 'Searching…' : 'Find HR & decision makers'}
        </button>
        {st?.rocketreach?.configured && (
          <button className="btn sm" onClick={() => run(true)} disabled={!!busy} title="Uses RocketReach credits. Skipped automatically if the free sources already found someone with an email.">
            <Search size={14} className={busy === 'paid' ? 'spin' : ''} /> {busy === 'paid' ? 'Looking up…' : 'Deep lookup (RocketReach)'}
          </button>
        )}
      </div>
      {msg.map((m, i) => <div key={i} className="muted small">{m}</div>)}
    </div>
  );
}

const TABS = [['overview', 'Overview'], ['people', 'People'], ['candidates', 'Candidates'], ['company', 'Company']];

function Description({ text }) {
  const blocks = useMemo(() => parseDescription(text), [text]);
  const [open, setOpen] = useState(false);
  const long = blocks.length > 10;
  const shown = open || !long ? blocks : blocks.slice(0, 8);
  return (
    <div className={'desc' + (long && !open ? ' clipped' : '')}>
      {shown.map((b, i) => b.type === 'h' ? <h5 key={i}>{b.text}</h5>
        : b.type === 'ul' ? <ul key={i}>{b.items.map((t, k) => <li key={k}>{t}</li>)}</ul>
        : <p key={i}>{b.text}</p>)}
      {long && <button className="btn sm desc-more" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show full description'}</button>}
    </div>
  );
}

function HowToApply({ j }) {
  const blocks = useMemo(() => parseDescription(j.description || ''), [j.description]);
  const steps = applyInstructions(blocks);
  const emails = useMemo(() => {
    const found = emailsIn(j.description || '');
    if (j.poster_email && !found.some((e) => e.email === j.poster_email.toLowerCase())) found.unshift({ email: j.poster_email.toLowerCase(), personal: false });
    return found;
  }, [j.description, j.poster_email]);
  const src = sourceInfo(j.source);
  const hasLink = j.url && j.url !== '#';
  const contact = j.poster_name ? { name: j.poster_name, title: j.poster_title, url: j.poster_profile_url }
    : j.contacts?.find((c) => c.role === 'recruiter' || c.role === 'hr');
  return (
    <section className="apply">
      <div className="apply-head"><Send size={15} /> <b>How to apply</b></div>
      <div className="apply-body">
        {steps && <p className="apply-steps">“{steps}”</p>}
        <div className="apply-actions">
          {hasLink && <a className="btn primary" href={j.url} target="_blank" rel="noreferrer">Apply on {src.label} <ExternalLink size={14} /></a>}
          {emails.map((e) => (
            <a key={e.email} className="btn" href={`mailto:${e.email}?subject=${encodeURIComponent('Application: ' + j.title)}`}><Mail size={14} /> Email {e.email}</a>
          ))}
        </div>
        {!hasLink && !emails.length && <p className="muted small">This post has no apply link or email. Reach out through the contacts in the People tab.</p>}
        {contact && (
          <div className="apply-contact">
            <Avatar name={contact.name || contact.email} size={30} />
            <div>
              <div className="small"><b>{contact.name || 'HR / careers mailbox'}</b>{contact.title ? ` · ${contact.title}` : ''}</div>
              <div className="muted small">{j.poster_name ? `Posted this job on ${src.label}` : 'Company HR contact'}</div>
            </div>
            {(contact.url || contact.profile_url) && <a className="btn sm" href={contact.url || contact.profile_url} target="_blank" rel="noreferrer"><Link2 size={13} /> Profile</a>}
          </div>
        )}
      </div>
    </section>
  );
}

function JobSkeleton() {
  return (
    <div className="jd">
      <div className="jd-head"><div className="skeleton" style={{ height: 22, width: '30%' }} /><div className="skeleton" style={{ height: 30, width: '75%' }} /><div className="skeleton" style={{ height: 20, width: '50%' }} /></div>
      <div className="jd-body"><div className="skeleton" style={{ height: 120 }} /><div className="skeleton" style={{ height: 220 }} /></div>
    </div>
  );
}


function LeadPanel({ j, onChanged }) {
  const [busy, setBusy] = useState(false);
  const ai = async () => {
    setBusy(true);
    try { const r = await api.aiScoreLeads([j.id]); if (r.error && !r.done) toast(r.error, true); onChanged(); } catch (e) { toast(e.message, true); }
    setBusy(false);
  };
  const manual = async (e) => { if (!e.target.value) return; try { await api.setLead(j.id, e.target.value); onChanged(); } catch (er) { toast(er.message, true); } };
  return (
    <div className="lead-panel">
      <LeadBadge status={j.lead_status} score={j.lead_score} method={j.lead_method} />
      <span className="small lead-why">{j.lead_reason ? j.lead_reason : 'Not graded yet'}<span className="muted"> · {j.lead_method === 'ai' ? 'AI graded' : j.lead_method === 'manual' ? 'set by a team member' : 'auto score'}</span></span>
      <span className="lead-actions">
        <button className="btn sm" onClick={ai} disabled={busy} title="Ask the AI model (OpenRouter) to grade this lead">{busy ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} Grade with AI</button>
        <select className="lead-set" value="" onChange={manual} title="Set the status yourself">
          <option value="">Set status…</option>{Object.entries(LEADS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </span>
    </div>
  );
}

export function JobDetail({ id, onOpenCompany, onOpenJob }) {
  const [j, setJ] = useState(null);
  const [tab, setTab] = useState('overview');
  const [candCount, setCandCount] = useState(null);
  const [send, setSend] = useState(false);
  const body = useRef();
  const load = () => api.job(id).then(setJ).catch(() => setJ({ error: true }));
  useEffect(() => { setJ(null); setTab('overview'); setCandCount(null); load(); }, [id]); // eslint-disable-line
  useEffect(() => { body.current?.closest('.drawer-body')?.scrollTo({ top: 0 }); }, [tab, id]);

  if (!j) return <JobSkeleton />;
  if (j.error) return <p className="muted" style={{ padding: 20 }}>Could not load job.</p>;
  const src = sourceInfo(j.source);
  const mailable = j.contacts?.some((c) => c.email && c.contact_status === 'active');
  const counts = { people: j.contacts?.length || 0, candidates: candCount };
  const chips = [[MapPin, j.location], [Clock, j.posted_at ? timeAgo(j.posted_at_effective) : `${timeAgo(j.posted_at_effective)} (first seen)`], [Factory, j.job_type], [Users, j.experience], [Wallet, j.salary]].filter(([, v]) => v);

  return (
    <div className="jd" ref={body}>
      <header className="jd-head">
        <div className="jd-meta"><SourceBadge source={j.source} />{!j.posted_at && <span className="muted small">posted time not published</span>}</div>
        <h2>{j.title}</h2>
        <div className="jd-company" onClick={() => j.company && onOpenCompany?.(j.company.id)}>
          <Avatar name={j.company_name} src={j.company?.logo_url} size={26} />
          <span>{j.company_name}</span>
        </div>
        <LeadPanel j={j} onChanged={load} />
        <div className="jd-chips">{chips.map(([Icon, v], i) => <span key={i} className="jd-chip"><Icon size={13} />{v}</span>)}</div>
        <div className="jd-actions">
          {j.url && j.url !== '#' && <a className="btn primary" href={j.url} target="_blank" rel="noreferrer">Apply on {src.label} <ExternalLink size={14} /></a>}
          {mailable && <button className="btn" onClick={() => setSend(true)}><Mail size={14} /> Email contacts</button>}
        </div>
        <nav className="jd-tabs">
          {TABS.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}{counts[k] != null && counts[k] !== 0 && <span className="count">{counts[k]}</span>}
              {tab === k && <motion.span layoutId="jd-tab" className="jd-tab-line" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
            </button>
          ))}
        </nav>
      </header>

      <div className="jd-body" key={tab}>
        {tab === 'overview' && (
          <>
            <HowToApply j={j} />
            {j.tags?.length > 0 && <section><h4>Skills</h4><div className="tags">{j.tags.slice(0, 16).map((t) => <span key={t} className="tag">{t}</span>)}</div></section>}
            <section>
              <h4>Job description</h4>
              {j.description ? <Description text={j.description} /> : <p className="muted small">The source did not publish a description. Open the original posting for details.</p>}
            </section>
          </>
        )}

        {tab === 'people' && (
          <>
            <section>
              <h4>Posted by</h4>
              {j.poster_name ? (
                <div className="card-block row gap">
                  <Avatar name={j.poster_name} size={38} />
                  <div>
                    <b>{j.poster_name}</b>
                    <div className="muted small">{j.poster_title}</div>
                    {j.poster_profile_url && <a className="small" href={j.poster_profile_url} target="_blank" rel="noreferrer">View profile</a>}
                    {j.poster_profile_url && !j.poster_email && <div style={{ marginTop: 6 }}><RevealButton jobId={j.id} onDone={load} label="Reveal poster's email & phone" /></div>}
                  </div>
                </div>
              ) : <p className="muted small"><User size={13} style={{ verticalAlign: -2 }} /> {src.label} did not publish a recruiter for this posting{j.contacts?.length ? ' — the company’s HR and decision makers are below.' : '.'}</p>}
            </section>
            <section>
              <h4>HR &amp; decision makers</h4>
              <ContactList contacts={j.contacts} onChanged={load} />
              {j.company && <FindContacts companyId={j.company.id} jobId={j.id} hasWebsite={!!j.company.website} onDone={load} />}
            </section>
          </>
        )}

        {tab === 'candidates' && <JobCandidates jobId={j.id} onCount={setCandCount} />}

        {tab === 'company' && (
          <>
            <section><h4>About the company</h4><CompanyBlock c={j.company} onOpenCompany={onOpenCompany} /></section>
            {j.other_jobs?.length > 0 && (
              <section>
                <h4>Other openings at this company</h4>
                <ul className="mini-list">
                  {j.other_jobs.map((o) => (
                    <li key={o.id} onClick={() => onOpenJob?.(o.id)}><span>{o.title}</span><span className="muted small">{timeAgo(o.posted_at)}</span></li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
      {send && <SendModal label={`${j.company_name}'s contacts`} target={{ filter: { companyId: j.company?.id, hasEmail: '1' } }} onClose={() => setSend(false)} onSent={load} />}
    </div>
  );
}

export function CompanyDetail({ id, onOpenJob }) {
  const [c, setC] = useState(null);
  const [send, setSend] = useState(false);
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
      <ContactList contacts={c.contacts} onChanged={load} />
      <FindContacts companyId={c.id} hasWebsite={!!c.website} onDone={load} />
      {c.contacts.some((x) => x.email && x.contact_status === 'active') && (
        <button className="btn primary" style={{ marginTop: 10 }} onClick={() => setSend(true)}><Send size={15} /> Email this company's contacts</button>
      )}
      {send && <SendModal label={`${c.name}'s contacts`} target={{ filter: { companyId: c.id, hasEmail: '1' } }} onClose={() => setSend(false)} onSent={load} />}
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
