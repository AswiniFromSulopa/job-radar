CREATE TABLE IF NOT EXISTS companies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  website TEXT,
  linkedin_url TEXT,
  logo_url TEXT,
  description TEXT,
  industry TEXT,
  size TEXT,
  headquarters TEXT,
  emails TEXT[] DEFAULT '{}',
  phones TEXT[] DEFAULT '{}',
  socials JSONB DEFAULT '{}',
  enriched_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
  id SERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  company_id INT REFERENCES companies(id) ON DELETE SET NULL,
  company_name TEXT,
  location TEXT,
  job_type TEXT,
  experience TEXT,
  salary TEXT,
  description TEXT,
  tags TEXT[] DEFAULT '{}',
  posted_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ DEFAULT now(),
  poster_name TEXT,
  poster_title TEXT,
  poster_profile_url TEXT,
  poster_email TEXT,
  UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS jobs_posted_idx ON jobs (COALESCE(posted_at, first_seen_at) DESC);
CREATE INDEX IF NOT EXISTS jobs_company_idx ON jobs (company_id);

CREATE TABLE IF NOT EXISTS scrape_runs (
  id SERIAL PRIMARY KEY,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  started_at TIMESTAMPTZ DEFAULT now(),
  finished_at TIMESTAMPTZ,
  total_found INT DEFAULT 0,
  total_new INT DEFAULT 0,
  details JSONB DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS custom_sources (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  selectors JSONB,
  enabled BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS contacts (
  id SERIAL PRIMARY KEY,
  company_id INT REFERENCES companies(id) ON DELETE CASCADE,
  job_id INT REFERENCES jobs(id) ON DELETE SET NULL,
  name TEXT,
  title TEXT,
  role TEXT NOT NULL DEFAULT 'other',  -- recruiter | hr | decision_maker | other
  email TEXT,
  phone TEXT,
  profile_url TEXT,
  confidence INT,
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_uniq ON contacts (company_id, (COALESCE(lower(email), lower(name))));
CREATE INDEX IF NOT EXISTS contacts_company_idx ON contacts (company_id);

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS email_status TEXT;

-- ===== Mailing =====
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS contact_status TEXT NOT NULL DEFAULT 'active'; -- active | bounced | do_not_contact
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS mail_status TEXT NOT NULL DEFAULT 'not_sent';  -- not_sent | scheduled | queued | sent | failed
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_sent_at TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_mail_error TEXT;

CREATE TABLE IF NOT EXISTS mail_accounts (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'smtp',          -- smtp | google
  label TEXT NOT NULL,
  host TEXT NOT NULL DEFAULT '',
  port INT NOT NULL DEFAULT 587,
  secure BOOLEAN NOT NULL DEFAULT false,
  username TEXT NOT NULL DEFAULT '',
  password_enc TEXT NOT NULL DEFAULT '',
  refresh_token_enc TEXT,
  google_email TEXT,
  aliases JSONB NOT NULL DEFAULT '[]',
  from_name TEXT NOT NULL DEFAULT '',
  from_email TEXT NOT NULL,
  daily_limit INT NOT NULL DEFAULT 400,
  hourly_limit INT NOT NULL DEFAULT 60,
  min_delay_sec INT NOT NULL DEFAULT 20,
  max_delay_sec INT NOT NULL DEFAULT 60,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_error TEXT,
  next_send_at TIMESTAMPTZ,
  created_by INT,                                  -- user id, filled in once login exists
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mail_templates (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  created_by INT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS campaigns (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',            -- draft | running | paused | completed | cancelled
  template_id INT REFERENCES mail_templates(id) ON DELETE SET NULL,
  account_id INT NOT NULL REFERENCES mail_accounts(id),
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  from_email TEXT,
  from_name TEXT,
  status_note TEXT,
  scheduled_at TIMESTAMPTZ,
  created_by INT,
  created_at TIMESTAMPTZ DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS campaigns_status_idx ON campaigns (status);

CREATE TABLE IF NOT EXISTS email_jobs (
  id SERIAL PRIMARY KEY,
  campaign_id INT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id INT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  to_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',          -- pending | sending | sent | failed | skipped
  attempts INT NOT NULL DEFAULT 0,
  run_after TIMESTAMPTZ NOT NULL DEFAULT now(),
  error TEXT,
  message_id TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (campaign_id, contact_id)
);
CREATE INDEX IF NOT EXISTS email_jobs_queue_idx ON email_jobs (status, run_after);
CREATE INDEX IF NOT EXISTS email_jobs_sent_idx ON email_jobs (sent_at);
CREATE INDEX IF NOT EXISTS email_jobs_contact_idx ON email_jobs (contact_id);

CREATE TABLE IF NOT EXISTS mail_attachments (
  id SERIAL PRIMARY KEY,
  campaign_id INT REFERENCES campaigns(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INT NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ===== Users & sessions =====
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,                      -- stored lower-case
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'sales',              -- admin | sales
  is_active BOOLEAN NOT NULL DEFAULT true,
  sender_account_id INT REFERENCES mail_accounts(id) ON DELETE SET NULL,  -- mailbox this person sends from
  sender_email TEXT,                               -- "send as" address on that mailbox
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
ALTER TABLE mail_attachments ADD COLUMN IF NOT EXISTS created_by INT;

-- ===== Candidates (found through Google's Programmable Search API, public LinkedIn profile snippets only) =====
CREATE TABLE IF NOT EXISTS candidates (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  headline TEXT,
  title TEXT,
  company TEXT,
  location TEXT,
  profile_url TEXT NOT NULL UNIQUE,                -- normalised https://www.linkedin.com/in/<slug>
  snippet TEXT,
  open_to_work TEXT NOT NULL DEFAULT 'unknown',    -- signal (public text says open to work) | unknown
  source TEXT NOT NULL DEFAULT 'google-search',
  status TEXT NOT NULL DEFAULT 'new',              -- new | shortlisted | contacted | rejected
  notes TEXT,
  found_at TIMESTAMPTZ DEFAULT now(),
  created_by INT
);
CREATE TABLE IF NOT EXISTS job_candidates (
  job_id INT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_id INT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  score INT NOT NULL DEFAULT 0,
  matched TEXT[] DEFAULT '{}',
  found_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (job_id, candidate_id)
);
CREATE INDEX IF NOT EXISTS job_candidates_cand_idx ON job_candidates (candidate_id);
CREATE TABLE IF NOT EXISTS search_usage (day DATE PRIMARY KEY, n INT NOT NULL DEFAULT 0);

-- ---- lead status (hot / warm / nurture / cold) ----
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lead_status TEXT;          -- hot | warm | nurture | cold
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lead_score INT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lead_reason TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lead_method TEXT;          -- rules | ai | manual
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lead_scored_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS jobs_lead_idx ON jobs (lead_status);

-- ---- paid contact-data providers (RocketReach, SignalHire) ----
CREATE TABLE IF NOT EXISTS provider_usage (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  kind TEXT NOT NULL,
  n INT NOT NULL DEFAULT 1,
  job_id INT,
  user_id INT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provider_usage_idx ON provider_usage (provider, created_at);

-- SignalHire answers asynchronously by calling our callback URL; one row per pending lookup.
CREATE TABLE IF NOT EXISTS provider_requests (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  item TEXT NOT NULL,
  contact_id INT REFERENCES contacts(id) ON DELETE CASCADE,
  job_id INT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | done | not_found | failed
  note TEXT,
  user_id INT,
  created_at TIMESTAMPTZ DEFAULT now(),
  finished_at TIMESTAMPTZ
);
