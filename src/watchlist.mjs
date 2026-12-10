// My validators and the owner's settings. Shared by the daemon, its page and the MCP tools.
import { checkAddress } from './address.mjs';
import { files, readJson, writeJson } from './store.mjs';

export const MAX_WATCH = 50;
export const DEFAULT_SETTINGS = { intervalMinutes: 5, hubAlerts: true };
const cleanLabel = v => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);

export function loadWatch(data) {
  const list = readJson(files(data).watch, []);
  return Array.isArray(list) ? list.filter(e => checkAddress(e?.address).ok) : [];
}

export function addWatch(data, address, label) {
  const c = checkAddress(address);
  if (!c.ok) return { ok: false, error: c.error };
  const list = loadWatch(data);
  const existing = list.find(e => e.address === c.address);
  if (existing) {
    if (cleanLabel(label)) existing.label = cleanLabel(label);
    writeJson(files(data).watch, list);
    return { ok: true, entry: existing, already: true };
  }
  if (list.length >= MAX_WATCH) return { ok: false, error: `At most ${MAX_WATCH} addresses.` };
  const entry = { address: c.address, label: cleanLabel(label) || `Validator ${list.length + 1}`, addedAt: Date.now() };
  list.push(entry);
  writeJson(files(data).watch, list);
  return { ok: true, entry };
}

/** Several addresses at once (space, comma, semicolon or new line between them). One name goes to a single address. */
export function addWatchMany(data, input, label) {
  const list = (Array.isArray(input) ? input : String(input ?? '').split(/[\s,;]+/)).map(a => String(a).trim()).filter(Boolean);
  if (!list.length) return { ok: false, error: 'Enter a trac1… address.' };
  if (list.length > MAX_WATCH) return { ok: false, error: `At most ${MAX_WATCH} addresses.` };
  const results = list.map(a => ({ input: a, ...addWatch(data, a, list.length === 1 ? label : undefined) }));
  const bad = results.filter(r => !r.ok);
  return { ok: bad.length === 0, added: results.filter(r => r.ok && !r.already).map(r => r.entry.address),
    ...(bad.length && { error: bad.map(r => `${r.input.slice(0, 16)}…: ${r.error}`).join(' ') }) };
}

export function removeWatch(data, address) {
  const c = checkAddress(address);
  const key = c.ok ? c.address : String(address ?? '').trim().toLowerCase();
  const list = loadWatch(data);
  const next = list.filter(e => e.address !== key);
  if (next.length === list.length) return { ok: false, error: 'This address is not in my validators.' };
  writeJson(files(data).watch, next);
  return { ok: true, removed: key };
}

export function loadSettings(data) {
  const s = readJson(files(data).settings, {}) ?? {};
  const n = Number(s.intervalMinutes);
  return { ...DEFAULT_SETTINGS, lang: s.lang ?? 'en', hubAlerts: s.hubAlerts !== false, intervalMinutes: Number.isFinite(n) ? Math.min(10, Math.max(5, Math.round(n))) : DEFAULT_SETTINGS.intervalMinutes };
}

export function saveSettings(data, { intervalMinutes, hubAlerts } = {}) {
  const f = files(data);
  const cur = readJson(f.settings, {}) ?? {};
  if (intervalMinutes !== undefined) {
    const n = Number(intervalMinutes);
    if (!Number.isFinite(n) || n < 5 || n > 10) return { ok: false, error: 'intervalMinutes: 5 to 10.' };
    cur.intervalMinutes = Math.round(n);
  }
  if (hubAlerts !== undefined) {
    if (typeof hubAlerts !== 'boolean') return { ok: false, error: 'hubAlerts: true or false.' };
    cur.hubAlerts = hubAlerts;
  }
  writeJson(f.settings, cur);
  return { ok: true, settings: loadSettings(data) };
}
