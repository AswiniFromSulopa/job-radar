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
