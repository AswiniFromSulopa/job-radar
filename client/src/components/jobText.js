// Turns the flat description text scraped from a job post into readable blocks:
// headings, bullet lists and paragraphs, plus any "how to apply" instructions and emails found inside it.
const HEADINGS = /^(about( the)?( role| job| us| company| team)?|job (description|summary|overview|responsibilities|requirements)|(key |core |main )?responsibilit(y|ies)|(what )?you('ll| will) (do|be doing|work on)|requirements?|qualifications?|(required |preferred |key |technical )?skills?( required)?|experience|who (you are|we are looking for)|what we('re| are) looking for|nice to have|good to have|benefits|perks|what we offer|why join( us)?|about you|the role|role overview|how to apply|to apply|apply( now| here)?|application process|selection process|work(ing)? (location|mode|hours)|eligibility|education|roles? (and|&) responsibilit(y|ies))\s*:?$/i;
const BULLET = /^\s*([-•*·▪●◦‣–]|\d{1,2}[.)])\s+/;
const APPLY_HEAD = /^(how to apply|to apply|apply( now| here)?|application process)\s*:?$/i;
export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const isHeading = (l) => {
  const t = l.trim().replace(/[*_#]+/g, '').trim();
  if (!t || t.length > 70 || BULLET.test(t)) return false;
  return HEADINGS.test(t) || (/:$/.test(t) && t.split(/\s+/).length <= 6) || (/^[A-Z][A-Z &/,'-]{3,}$/.test(t) && t.split(/\s+/).length <= 6);
};

export function parseDescription(text = '') {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const blocks = [];
  let list = null, para = [];
  const flushPara = () => { if (para.length) { blocks.push({ type: 'p', text: para.join(' ') }); para = []; } };
  const flushList = () => { if (list) { blocks.push({ type: 'ul', items: list }); list = null; } };
  for (const l of lines) {
    if (!l) { flushPara(); flushList(); continue; }
    if (isHeading(l)) { flushPara(); flushList(); blocks.push({ type: 'h', text: l.replace(/[*_#:]+/g, '').trim() }); continue; }
    if (BULLET.test(l)) { flushPara(); (list ||= []).push(l.replace(BULLET, '')); continue; }
    flushList();
    // a long line is its own paragraph; short consecutive lines belong together
    if (l.length > 160) { flushPara(); blocks.push({ type: 'p', text: l }); } else para.push(l);
  }
  flushPara(); flushList();
  return blocks;
}

// The text under a "How to apply" style heading, if the post has one.
export function applyInstructions(blocks) {
  const i = blocks.findIndex((b) => b.type === 'h' && APPLY_HEAD.test(b.text));
  if (i < 0) return null;
  const out = [];
  for (const b of blocks.slice(i + 1)) {
    if (b.type === 'h') break;
    out.push(b.type === 'ul' ? b.items.join(' · ') : b.text);
  }
  return out.join(' ').slice(0, 400) || null;
}

const PERSONAL = /@(gmail|yahoo|outlook|hotmail|rediffmail)\./i;
export function emailsIn(text = '') {
  return [...new Set((text.match(EMAIL_RE) || []).map((e) => e.toLowerCase()))].filter((e) => !/\.(png|jpg|gif|svg)$/.test(e)).slice(0, 3)
    .map((e) => ({ email: e, personal: PERSONAL.test(e) }));
}
