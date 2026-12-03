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
