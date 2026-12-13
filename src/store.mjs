// Files in the data folder. Every write goes through a temp file, so readers never see half a file.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const files = data => ({
  watch: join(data, 'watch.json'),        // my validators: [{ address, label, addedAt }]
  settings: join(data, 'settings.json'),  // language, refresh interval
  records: join(data, 'records.json'),    // the network's records of the last 8 days, compact
  info: join(data, 'info.json'),          // validator-info per address (role, license, balance), with the time it was read
  last: join(data, 'last-seen.json'),     // last validation of validators that did not validate in the window
  holders: join(data, 'holders.json'),    // the on-demand scan of every holder (license holders found)
  state: join(data, 'state.json'),        // the last pass: the ranking table, network numbers, my validators
  hours: join(data, 'hours.json'),        // validations per hour of every validator over 7 days (for the chart)
  alerts: join(data, 'alerts.json'),      // open conditions and the events log
  history: join(data, 'history.json'),    // per UTC day: place, validations, without downtime (35 days)
  hubAlerts: join(data, 'hub-alerts.json'), // alerts sent to AgentHub notifications and still open there
  funding: join(data, 'funding.json'),    // incoming TNK transfers of every validator (for "probably one owner", off by default)
  claims: join(data, 'claims.json'),      // names proven with a signature of the validator's key, and open challenges
  roles: join(data, 'roles.json'),        // validator role of my validators over the last reads (for "role lost")
  pid: join(data, 'daemon.pid'),          // the running daemon: pid, a random run token, the page port
});

export function readJson(path, fallback = null) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
}

export function writeJson(path, value) {
  const tmp = path + '.' + process.pid + '.tmp';
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  renameSync(tmp, path);
}

export function mtime(path) {
  try { return statSync(path).mtimeMs; } catch { return 0; }
}

export function ensureData(data) {
  mkdirSync(data, { recursive: true, mode: 0o700 });
}
