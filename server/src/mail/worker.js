// Background sender. Runs inside the API process and polls PostgreSQL for work (no Redis needed).
// Jobs are claimed with FOR UPDATE SKIP LOCKED, one email at a time per mailbox, with random delays and daily/hourly limits.
import { pool, query } from '../db.js';
import { classifyError, sendMail } from './mailer.js';
import { unsubToken } from './crypto.js';
import { appUrl } from './google.js';
import { composeHtml, contactVars, htmlToText, render } from './template.js';

const IDLE_MS = 5 * 60 * 1000;
const MIN_WAIT_MS = 500;
const LIMIT_WAIT_MS = 60 * 1000;
const MAX_ATTEMPTS = 3;
const LATE_HOURS = 6;

const log = (...a) => console.log(`[mail ${new Date().toISOString()}]`, ...a);
const rand = (min, max) => min + Math.random() * (max - min);

let stopping = false;
let wake = null;
export const wakeWorker = () => wake?.();
const sleepUntilWoken = (ms) => new Promise((resolve) => {
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); wake = null; resolve(); }
  wake = done;
});

const fileCache = new Map();
async function attachmentsOf(campaignId) {
  const hit = fileCache.get(campaignId);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.files;
  const { rows } = await query('SELECT filename, content_type, data FROM mail_attachments WHERE campaign_id = $1 ORDER BY id', [campaignId]);
  const files = rows.map((r) => ({ filename: r.filename, contentType: r.content_type, content: r.data }));
  fileCache.set(campaignId, { at: Date.now(), files });
  if (fileCache.size > 3) fileCache.delete(fileCache.keys().next().value);
  return files;
}

async function claimJob(accountId) {
  const { rows } = await query(
    `UPDATE email_jobs SET status = 'sending', attempts = attempts + 1
     WHERE id = (
       SELECT j.id FROM email_jobs j JOIN campaigns c ON c.id = j.campaign_id
       WHERE c.account_id = $1 AND c.status = 'running' AND j.status = 'pending' AND j.run_after <= now()
       ORDER BY j.run_after, j.id FOR UPDATE OF j SKIP LOCKED LIMIT 1)
     RETURNING id`, [accountId]);
  return rows[0]?.id ?? null;
}

// A scheduled batch whose time passed more than LATE_HOURS ago with nothing sent (the app was off) is held, not sent out of the blue.
async function holdLateBatches() {
  const note = `This batch was scheduled more than ${LATE_HOURS} hours ago but could not be sent on time. Resume to send it now, or cancel it.`;
  const { rows } = await query(
    `UPDATE campaigns c SET status = 'paused', status_note = $1
     WHERE c.status = 'running' AND c.scheduled_at IS NOT NULL AND c.scheduled_at < now() - make_interval(hours => $2::int)
       AND NOT EXISTS (SELECT 1 FROM email_jobs j WHERE j.campaign_id = c.id AND j.status IN ('sent','failed','sending'))
     RETURNING c.id`, [note, LATE_HOURS]);
  rows.forEach((r) => log(`campaign ${r.id} held: scheduled time missed by more than ${LATE_HOURS}h`));
}

// Contacts show "scheduled" until their batch is due, then "queued".
const promoteDue = () => query(
  `UPDATE contacts SET mail_status = 'queued'
   WHERE mail_status = 'scheduled' AND id IN (
     SELECT j.contact_id FROM email_jobs j JOIN campaigns c ON c.id = j.campaign_id
     WHERE j.status = 'pending' AND c.status = 'running' AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()))`);

const setNote = (id, note) => query('UPDATE campaigns SET status_note = $2 WHERE id = $1 AND status_note IS DISTINCT FROM $2', [id, note]);

async function processAccount(acc, campaignIds) {
  const now = Date.now();
  if (acc.next_send_at && new Date(acc.next_send_at).getTime() > now) return { wait: new Date(acc.next_send_at).getTime() - now, drained: false };

  const { rows: [cnt] } = await query(
    `SELECT count(*) FILTER (WHERE j.sent_at >= now() - interval '24 hours')::int AS day,
            count(*) FILTER (WHERE j.sent_at >= now() - interval '1 hour')::int AS hour
     FROM email_jobs j JOIN campaigns c ON c.id = j.campaign_id WHERE c.account_id = $1 AND j.status = 'sent'`, [acc.id]);
  if (cnt.day >= acc.daily_limit || cnt.hour >= acc.hourly_limit) {
    const which = cnt.day >= acc.daily_limit ? 'Daily' : 'Hourly';
    for (const id of campaignIds) await setNote(id, `${which} sending limit reached. Sending resumes automatically.`);
    return { wait: LIMIT_WAIT_MS, drained: false };
  }

  const jobId = await claimJob(acc.id);
  if (!jobId) {
    const { rows: [n] } = await query(
      `SELECT min(j.run_after) AS at FROM email_jobs j JOIN campaigns c ON c.id = j.campaign_id
       WHERE j.status = 'pending' AND c.account_id = $1 AND c.status = 'running'`, [acc.id]);
    const at = n.at ? new Date(n.at).getTime() : null;
    return { wait: at ? Math.max(MIN_WAIT_MS, at - Date.now()) : IDLE_MS, drained: !at };
  }

  const { rows: [job] } = await query(
    `SELECT j.id, j.attempts, j.campaign_id, j.contact_id, x.id AS cid, x.name, x.email, x.phone, x.title, x.role, x.contact_status,
            c.name AS company, c.website, jc.n AS job_count, lj.title AS job_title, lj.url AS job_url, lj.location AS job_location,
            cp.subject, cp.body_html, cp.from_email, cp.from_name
     FROM email_jobs j JOIN contacts x ON x.id = j.contact_id JOIN companies c ON c.id = x.company_id JOIN campaigns cp ON cp.id = j.campaign_id
     LEFT JOIN LATERAL (SELECT count(*)::int AS n FROM jobs WHERE company_id = c.id) jc ON true
     LEFT JOIN LATERAL (SELECT title, url, location FROM jobs WHERE company_id = c.id ORDER BY COALESCE(posted_at, first_seen_at) DESC LIMIT 1) lj ON true
     WHERE j.id = $1`, [jobId]);

  if (job.contact_status !== 'active' || !job.email) {
    await query(`UPDATE email_jobs SET status = 'skipped', error = $2 WHERE id = $1`, [jobId, job.email ? `Contact is ${job.contact_status.replace(/_/g, ' ')}` : 'Contact has no email address']);
    await query(`UPDATE contacts SET mail_status = 'not_sent' WHERE id = $1`, [job.cid]);
    return { wait: MIN_WAIT_MS, drained: false };
  }

  const to = job.email;
  const unsub = `${appUrl()}/api/mail/unsubscribe?t=${unsubToken(job.cid)}`;
  const vars = contactVars({ ...job, unsubscribe_url: unsub });
  const html = composeHtml(job.body_html, vars);
  const delay = rand(acc.min_delay_sec, Math.max(acc.min_delay_sec, acc.max_delay_sec)) * 1000;

  try {
    const attachments = await attachmentsOf(job.campaign_id);
    const info = await sendMail(acc, {
      to, subject: render(job.subject, vars), html, text: htmlToText(html), attachments,
      headers: { 'List-Unsubscribe': `<${unsub}>` },
    }, { fromEmail: job.from_email, fromName: job.from_name });
    await query(`UPDATE email_jobs SET status = 'sent', sent_at = now(), message_id = $2, error = NULL, to_email = $3 WHERE id = $1`, [jobId, info.messageId, to]);
    await query(`UPDATE contacts SET mail_status = 'sent', last_sent_at = now(), last_mail_error = NULL WHERE id = $1`, [job.cid]);
    await query(`UPDATE mail_accounts SET last_error = NULL WHERE id = $1`, [acc.id]);
    log(`sent -> ${to}`);
  } catch (err) {
    const { kind, message } = classifyError(err);
    const limitHit = /daily|limit|quota|too many|rate/i.test(message);
    if (kind === 'auth' || limitHit) {
      // Account-level problem: put the job back and pause the campaigns instead of burning through recipients.
      await query(`UPDATE email_jobs SET status = 'pending', attempts = attempts - 1, run_after = now() + interval '10 minutes' WHERE id = $1`, [jobId]);
      await query(`UPDATE campaigns SET status = 'paused', status_note = $2 WHERE account_id = $1 AND status = 'running'`,
        [acc.id, kind === 'auth' ? 'Mailbox login failed. Reconnect the mailbox (or fix its password) and resume.' : 'Provider rate limit hit. Resume later.']);
      await query(`UPDATE mail_accounts SET last_error = $2 WHERE id = $1`, [acc.id, message]);
      log(`account ${acc.label} paused: ${message}`);
    } else if (kind === 'rejected') {
      await query(`UPDATE email_jobs SET status = 'failed', error = $2 WHERE id = $1`, [jobId, message]);
      await query(`UPDATE contacts SET contact_status = 'bounced', mail_status = 'failed', last_mail_error = $2 WHERE id = $1`, [job.cid, message]);
      log(`rejected ${to}: ${message}`);
    } else if (job.attempts >= MAX_ATTEMPTS) {
      await query(`UPDATE email_jobs SET status = 'failed', error = $2 WHERE id = $1`, [jobId, message]);
      await query(`UPDATE contacts SET mail_status = 'failed', last_mail_error = $2 WHERE id = $1`, [job.cid, message]);
    } else {
      await query(`UPDATE email_jobs SET status = 'pending', error = $2, run_after = now() + make_interval(mins => $3::int) WHERE id = $1`, [jobId, message, 2 ** job.attempts]);
    }
  }

  await query(`UPDATE mail_accounts SET next_send_at = now() + make_interval(secs => $2::float) WHERE id = $1`, [acc.id, delay / 1000]);
  return { wait: delay, drained: false };
}

async function completeFinished() {
  const { rows } = await query(`SELECT id FROM campaigns WHERE status = 'running'`);
  for (const { id } of rows) {
    const { rows: [o] } = await query(`SELECT count(*)::int n FROM email_jobs WHERE campaign_id = $1 AND status IN ('pending','sending')`, [id]);
    if (o.n === 0) {
      await query(`UPDATE campaigns SET status = 'completed', finished_at = now(), status_note = NULL WHERE id = $1`, [id]);
      log(`campaign ${id} completed`);
    }
  }
}

async function tick() {
  const { rows: running } = await query(`SELECT id, account_id FROM campaigns WHERE status = 'running'`);
  if (!running.length) return IDLE_MS;
  await holdLateBatches();
  await promoteDue();

  const byAccount = new Map();
  for (const c of running) byAccount.set(c.account_id, [...(byAccount.get(c.account_id) ?? []), c.id]);
  const { rows: accounts } = await query('SELECT * FROM mail_accounts WHERE id = ANY($1)', [[...byAccount.keys()]]);

  const outcomes = await Promise.all(accounts.map(async (acc) => {
    if (!acc.is_active) {
      await query(`UPDATE campaigns SET status = 'paused', status_note = 'Mailbox is switched off.' WHERE account_id = $1 AND status = 'running'`, [acc.id]);
      return { wait: IDLE_MS, drained: false };
    }
    try { return await processAccount(acc, byAccount.get(acc.id)); }
    catch (e) { log(`error on account ${acc.label}:`, e.message); return { wait: 10_000, drained: false }; }
  }));

  if (outcomes.some((o) => o.drained)) await completeFinished();
  return Math.min(IDLE_MS, Math.max(MIN_WAIT_MS, Math.min(...outcomes.map((o) => o.wait))));
}

export async function startMailWorker() {
  // Jobs left mid-send by a crash go back to the queue.
  const r = await query(`UPDATE email_jobs SET status = 'pending' WHERE status = 'sending'`);
  if (r.rowCount) log(`recovered ${r.rowCount} interrupted job(s)`);
  // Files uploaded in a send dialog that was never completed.
  await query(`DELETE FROM mail_attachments WHERE campaign_id IS NULL AND created_at < now() - interval '1 day'`);
  log('mail worker started');
  (async () => {
    let failures = 0;
    while (!stopping) {
      try {
        const wait = await tick();
        failures = 0;
        await sleepUntilWoken(wait);
      } catch (e) {
        failures++;
        log('tick failed:', e.message);
        await new Promise((res) => setTimeout(res, Math.min(60000, 3000 * 2 ** failures)));
      }
    }
  })();
}

export const stopMailWorker = () => { stopping = true; wake?.(); };
void pool;
