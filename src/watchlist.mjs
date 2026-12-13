// My validators and the owner's settings. Shared by the daemon, its page and the MCP tools.
// Errors carry a code (and params) the page translates; `error` stays an English sentence for agents and the CLI.
import { checkAddress } from './address.mjs';
import { files, readJson, writeJson } from './store.mjs';

export const MAX_WATCH = 50;
// groups: "probably one owner" (reads every validator's funding: about 3 requests each) — off until the owner turns it on.
export const DEFAULT_SETTINGS = { intervalMinutes: 5, hubAlerts: true, groups: false };
const cleanLabel = v => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
const fail = (code, error, params = {}) => ({ ok: false, code, params, error });

export function loadWatch(data) {
  const list = readJson(files(data).watch, []);
  return Array.isArray(list) ? list.filter(e => checkAddress(e?.address).ok) : [];
}

/** The first free default name: "Validator 1", "Validator 2", … (never one already in the list). */
export function defaultLabel(list) {
  const used = new Set(list.map(e => e.label));
  for (let n = 1; ; n++) if (!used.has(`Validator ${n}`)) return `Validator ${n}`;
}

export function addWatch(data, address, label) {
  const c = checkAddress(address);
  if (!c.ok) return { ok: false, code: c.code, params: c.params, error: c.error };
  const list = loadWatch(data);
  const existing = list.find(e => e.address === c.address);
  if (existing) {
    if (cleanLabel(label)) existing.label = cleanLabel(label);
    writeJson(files(data).watch, list);
    return { ok: true, entry: existing, already: true };
  }
  if (list.length >= MAX_WATCH) return fail('maxWatch', `At most ${MAX_WATCH} addresses.`, { n: MAX_WATCH });
  const entry = { address: c.address, label: cleanLabel(label) || defaultLabel(list), addedAt: Date.now() };
  list.push(entry);
  writeJson(files(data).watch, list);
  return { ok: true, entry };
}

export const isLicense = v => /^#?\d{1,6}$/.test(String(v ?? '').trim());

/**
 * Several addresses at once (space, comma, semicolon or new line between them). One name goes to a single address.
 * A license number ("129" or "#129") is looked up with byLicense(number) → address or null.
 */
export function addWatchMany(data, input, label, { byLicense = () => null } = {}) {
  const list = (Array.isArray(input) ? input : String(input ?? '').split(/[\s,;]+/)).map(a => String(a).trim()).filter(Boolean);
  if (!list.length) return fail('empty', 'Enter a trac1… address or a license number.');
  if (list.length > MAX_WATCH) return fail('maxWatch', `At most ${MAX_WATCH} addresses.`, { n: MAX_WATCH });
  const results = list.map(a => {
    if (isLicense(a)) {
      const n = a.replace(/^#/, ''), found = byLicense(n);
      if (!found) return { input: a, ...fail('licenseUnknown', `No validator with license #${n} in the table yet.`, { n }) };
      return { input: a, ...addWatch(data, found, list.length === 1 ? label : undefined) };
    }
    return { input: a, ...addWatch(data, a, list.length === 1 ? label : undefined) };
  });
  const bad = results.filter(r => !r.ok);
  return { ok: bad.length === 0, added: results.filter(r => r.ok && !r.already).map(r => r.entry.address),
    ...(bad.length && { code: 'some', failed: bad.map(r => ({ input: r.input.slice(0, 20), code: r.code, params: r.params })),
      error: bad.map(r => `${r.input.slice(0, 16)}…: ${r.error}`).join(' ') }) };
}

export function removeWatch(data, address) {
  const c = checkAddress(address);
  const key = c.ok ? c.address : String(address ?? '').trim().toLowerCase();
  const list = loadWatch(data);
  const next = list.filter(e => e.address !== key);
  if (next.length === list.length) return fail('notInList', 'This address is not in my validators.');
  writeJson(files(data).watch, next);
  return { ok: true, removed: key };
}

export function loadSettings(data) {
  const s = readJson(files(data).settings, {}) ?? {};
  const n = Number(s.intervalMinutes);
  return { ...DEFAULT_SETTINGS, lang: s.lang ?? 'en', hubAlerts: s.hubAlerts !== false, groups: s.groups === true,
    intervalMinutes: Number.isFinite(n) ? Math.min(10, Math.max(5, Math.round(n))) : DEFAULT_SETTINGS.intervalMinutes };
}

export function saveSettings(data, { intervalMinutes, hubAlerts, groups } = {}) {
  const f = files(data);
  const cur = readJson(f.settings, {}) ?? {};
  if (intervalMinutes !== undefined) {
    const n = Number(intervalMinutes);
    if (!Number.isFinite(n) || n < 5 || n > 10) return fail('interval', 'intervalMinutes: 5 to 10.');
    cur.intervalMinutes = Math.round(n);
  }
  for (const [k, v] of [['hubAlerts', hubAlerts], ['groups', groups]]) {
    if (v === undefined) continue;
    if (typeof v !== 'boolean') return fail('boolean', `${k}: true or false.`, { name: k });
    cur[k] = v;
  }
  writeJson(f.settings, cur);
  return { ok: true, settings: loadSettings(data) };
}
