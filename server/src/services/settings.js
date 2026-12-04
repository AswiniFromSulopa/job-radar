import { query } from '../db.js';

export const DEFAULTS = {
  keywords: ['software developer'],
  locations: ['India'],
  schedule: '0 8 * * *', // every day at 08:00 server time
  scheduleEnabled: true,
  hunterApiKey: '',
  searchProvider: 'serper',  // serper | google
  serperApiKey: '',      // serper.dev API key
  googleSearchKey: '',   // Google Programmable Search API key
  googleSearchCx: '',    // Search engine id (set to search linkedin.com/in/*)
  openrouterApiKey: '',  // openrouter.ai key, used for AI lead status
  openrouterModel: 'meta-llama/llama-3.3-70b-instruct:free',
  rocketreachApiKey: '',
  rocketreachLookups: 3, // max people revealed (credits spent) per click
  signalhireApiKey: '',
  signalhireMonthlyLimit: 2000,
  publicBaseUrl: '',     // public https URL of this app; SignalHire sends its results there
  indiaOnly: true,
  maxAgeHours: 24,
  maxPages: 2,
  sources: { remoteok: true, remotive: true, arbeitnow: true, linkedin: true, naukri: true, indeed: true },
};

export async function getSettings() {
  const { rows } = await query('SELECT key, value FROM settings');
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { ...DEFAULTS, ...stored, sources: { ...DEFAULTS.sources, ...(stored.sources || {}) } };
}

export async function saveSettings(patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULTS)) continue;
    await query(
      'INSERT INTO settings(key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
      [key, JSON.stringify(value)]
    );
  }
  return getSettings();
}

// Secrets never leave the server: the client only learns whether each one is set.
export const SECRET_KEYS = ['hunterApiKey', 'googleSearchKey', 'serperApiKey', 'openrouterApiKey', 'rocketreachApiKey', 'signalhireApiKey'];
export function publicSettings(all) {
  const out = { ...all };
  for (const k of SECRET_KEYS) { delete out[k]; const base = k.replace(/(ApiKey|SearchKey)$/, ''); out['has' + base[0].toUpperCase() + base.slice(1) + 'Key'] = !!all[k]; }
  return out;
}
