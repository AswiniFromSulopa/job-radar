# Deploying JobRadar (Vercel website + always-on API + hosted Postgres)

Vercel serves the website. The API needs a host that keeps running (it sends email, runs the daily scrape and scores leads in the background), so it goes on Render, Railway or Fly. The database is hosted Postgres.

```
Browser ──> Vercel (client)  ── /api/* rewrite ──>  API host (server)  ──>  Postgres (Neon / Supabase)
```

## 0. Push the code
Commit and push this repo to GitHub (`AswiniFromSulopa/job-radar`). Never commit `server/.env`.

## 1. Database (Neon or Supabase, free tier is fine)
Create a project and copy the connection string (`postgresql://…`). Tables are created automatically when the API first starts.

## 2. API (Render shown; Railway/Fly: root directory `server`, start command `npm start`)
1. Render → New → Blueprint → pick the repo (it reads `render.yaml`), or New Web Service with Root Directory `server`, Build `npm install`, Start `npm start`.
2. Use an always-on plan (not the sleeping free one) so mail sending and the 8:00 scrape keep running.
3. Environment variables (see `server/.env.example`):
   - `DATABASE_URL` – from step 1
   - `ENCRYPTION_KEY` – 64 hex chars: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep it forever.
   - `APP_URL` – your final Vercel address, e.g. `https://jobradar.vercel.app` (you can fill it in after step 3)
   - `NODE_ENV=production`
   - optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
4. Open `https://YOUR-API-HOST/health` – it should answer `{"ok":true}`.

## 3. Website on Vercel
1. Edit `client/vercel.json`: replace `YOUR-API-HOST` with the API host from step 2 (no trailing slash). Commit and push.
2. Vercel → Add New Project → import the repo → **Root Directory: `client`**. Framework Vite is detected; no environment variables are needed.
3. Deploy. Then set `APP_URL` on the API host to the Vercel address and redeploy the API.

## 4. First admin user
Run against the hosted database (from `server/`, with `DATABASE_URL` set in your shell or `.env`):
```
npm run users
```
If nobody exists, open the site and use the first-run setup screen to create the admin. To change a password: `npm run reset-password -- you@company.com NewPassword123`.

## 5. After it is live
- **Settings page**: paste the Serper, OpenRouter, Hunter, RocketReach and SignalHire keys (stored in the database).
- **SignalHire**: set *Public app URL* to your API host address (`https://YOUR-API-HOST`) so it can call back.
- **Google sign-in** (optional): in Google Cloud add the redirect URI `https://YOUR-VERCEL-URL/api/mail/google/callback`.
- Moving existing local data: `pg_dump` your local `jobradar` database and `psql` it into the hosted one.

## Notes
- The `/api` rewrite keeps the browser on one address, so login cookies work without CORS setup.
- Vercel's rewrite proxy times out after about 30 s on long requests; very long scrapes started from the button run on the API host and report back, so this is fine for normal use.
