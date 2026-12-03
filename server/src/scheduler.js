import cron from 'node-cron';
import { getSettings } from './services/settings.js';
import { runScrape } from './services/runner.js';

let task = null;

export async function startScheduler() {
  if (task) task.stop();
  task = null;
  const s = await getSettings();
  if (!s.scheduleEnabled) return null;
  if (!cron.validate(s.schedule)) {
    console.warn('Invalid cron expression, scheduler disabled:', s.schedule);
    return null;
  }
  task = cron.schedule(s.schedule, () => {
    console.log('[scheduler] daily scrape starting');
    runScrape('scheduled').catch((e) => console.error('[scheduler] failed:', e.message));
  });
  console.log(`[scheduler] daily scrape scheduled: "${s.schedule}"`);
  return s.schedule;
}
