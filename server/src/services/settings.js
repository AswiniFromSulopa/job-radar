import { query } from '../db.js';

export const DEFAULTS = {
  keywords: ['software developer'],
  locations: ['India'],
  schedule: '0 8 * * *', // every day at 08:00 server time
  scheduleEnabled: true,
  hunterApiKey: '',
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
