# JobRadar – job intelligence for the sales team

React (Vite) + Node/Express + PostgreSQL. Collects jobs posted in the last 24h from several platforms,
shows them in one table with the source of every row, and enriches the hiring company.

## Run

```
npm run install:all
# create the DB once:  createdb -U postgres sales_jobs
# copy server/.env.example to server/.env and set PGPASSWORD
npm run server      # API on :4100 (creates tables, starts the daily scheduler)
npm run client      # UI on :5174
```

`npm run scrape` runs one scrape from the command line. The UI also has a "Run scrape now" button.

## How it works
- `server/src/scrapers/*` – one file per platform; each returns normalised jobs.
- `server/src/services/runner.js` – runs all enabled sources, keeps jobs newer than `maxAgeHours` (24), upserts jobs and companies.
- `server/src/services/enrich.js` – fetches company website / LinkedIn company page: description, logo, emails, phones, socials.
- `server/src/scheduler.js` – node-cron, default `0 8 * * *` (08:00 server time), editable in Settings.
- Custom career pages: add in Settings. Pages with schema.org `JobPosting` JSON-LD work from a URL alone.

## Source status
| Source | Status |
|---|---|
| LinkedIn (public guest search) | Works; recruiter ("hiring team") shown only when LinkedIn exposes it publicly |
| RemoteOK, Remotive, Arbeitnow | Official public JSON feeds – reliable |
| Company career pages | Works for JSON-LD pages or CSS selectors |
| Naukri, Indeed | Block automated requests (HTTP 406 / 403). They are reported as blocked in the run log. Reliable access needs an official/partner API or a licensed data provider. |

Respect each site's terms of service and robots rules when adding sources.

## Email (mass mailing)

Contacts -> tick people (or "Select all matching") -> **Send email**. Pick a template and mailbox, send now or schedule.

- **Mailboxes**: SMTP, or Gmail / Google Workspace (set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL` in `server/.env`;
  redirect URI is `APP_URL/api/mail/google/callback`). Passwords/tokens are AES-256 encrypted with `ENCRYPTION_KEY`
  (generated into `server/.env` on first use, keep it safe).
- **Templates**: placeholders `{{firstName|there}}`, `{{company}}`, `{{jobTitle}}`, `{{jobLink}}`, `{{jobLocation}}`, `{{jobCount}}`, `{{role}}`, `{{title}}`, `{{website}}`.
- **Safe sending**: a background worker inside the API sends one email at a time with random delays, per-mailbox hourly/daily limits,
  retries, bounce handling, and pauses a campaign if the mailbox login or quota fails.
- **Unsubscribe**: every email carries an unsubscribe link and `List-Unsubscribe` header; unsubscribed/bounced contacts are never emailed again.
  Set `APP_URL` to the public address of the app, otherwise the link points to localhost.

## Login & roles

On first start the app asks you to create the **admin** account. After that everyone signs in (30-day session cookie, httpOnly).

| | Admin | Sales |
|---|---|---|
| Jobs, companies, contacts, import, export | yes | yes |
| Find HR / decision makers, edit company website | yes | yes |
| Send email, own campaigns, templates (edit own) | yes | yes — only from the mailbox an admin assigned |
| See other people's campaigns | all | only their own |
| Mailboxes, Team, Settings, scrape runs / "Run scrape now" | yes | no |

Admins add people on the **Team** page and assign each Sales user a mailbox (and a "send as" address for Gmail).
Safety: passwords are scrypt-hashed, login is rate-limited, the last active admin can't be removed, and switching a user off or changing
their password/role ends their sessions.

Forgot the admin password:

    npm run users                                  # list accounts
    npm run reset-password -- you@example.com NewPassword123
    npm run make-admin -- you@example.com

## Candidates

Job drawer -> **Find candidates** searches for public LinkedIn profiles through **Serper.dev** (default) or Google's Programmable Search API
(`site:linkedin.com/in "<title>" <skills> ("open to work" OR "#opentowork") <city>`), keeps those whose public text signals open-to-work,
and scores each against the job. Admin: Settings -> *Candidate search* -> paste a Serper API key (2,500 free searches on sign-up), or for Google the search-engine ID
(limited to `linkedin.com/in/*`) and API key (100 free/day). Each button press uses 2 searches. Only title/snippet/link from Google are stored - no emails or phones, LinkedIn is never opened.
The "open to work" flag is the candidate's own public text, not a confirmation.
