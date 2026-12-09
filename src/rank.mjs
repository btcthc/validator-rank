// The ranking: a pure function of the cached records, validator-info and my validators. No network.
// Validator = role validator by validator-info, or at least one validation in the window, or a license holder found by
// the holders scan. Place: 1 + the number of validators with a strictly larger count (equal counts share a place).
import { DAY, HOUR } from './records.mjs';

export const median = a => { const s = [...a].sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };

/** "36552500000000000000" or "2.06e+24" (18 decimals) → TRAC as a number. */
export function trac(u) {
  if (u == null) return null;
  const s = String(u);
  if (/^\d+$/.test(s)) { const n = BigInt(s); return Number(n / 10n ** 14n) / 1e4; }
  const n = Number(s); return Number.isFinite(n) ? n / 1e18 : null;
}

/**
 * records: Map id → [at, va, type]; info: { address: { validator, license, balance, staked } }; mine: { address: label };
 * lastSeen: { address: ms } for validators without validations in the window.
 * Returns the table, network numbers, the hourly series of every validator and the validation times of mine.
 */
export function computeRanking({ records, info = {}, mine = {}, lastSeen = {}, days = 7, now = Date.now(), coverHours = null }) {
  const from = now - days * DAY;
  const hourStart = Math.floor(now / HOUR) * HOUR - (days * 24 - 1) * HOUR; // the first bar; the last one is the current hour
  const bars = days * 24;
  const v = new Map();
  let total1 = 0, totalN = 0, recordsN = 0, newest = 0;
  const times = Object.fromEntries(Object.keys(mine).map(a => [a, []]));
  for (const [at, va] of records.values()) {
    if (at < from || at > now + 60_000) continue;
    recordsN++; if (at > newest) newest = at;
    if (!va) continue;
    let x = v.get(va);
    if (!x) { x = { d1: 0, dN: 0, last: 0, hours: new Array(bars).fill(0) }; v.set(va, x); }
    x.dN++; totalN++;
    if (at >= now - DAY) { x.d1++; total1++; }
    if (at > x.last) x.last = at;
    const h = Math.floor((at - hourStart) / HOUR);
    if (h >= 0 && h < bars) x.hours[h]++;
    if (times[va]) times[va].push(at);
  }
  for (const a of Object.keys(times)) times[a].sort((p, q) => p - q);
  const addrs = new Set([...v.keys(), ...Object.keys(mine), ...Object.keys(info).filter(a => info[a]?.validator || info[a]?.license)]);
  const rows = [...addrs].map(a => {
    const i = info[a] ?? {}, x = v.get(a);
    return { address: a, mine: mine[a] ?? null, license: i.license ?? null, validator: i.validator ?? null,
      d1: x?.d1 ?? 0, dN: x?.dN ?? 0, last: x?.last || lastSeen[a] || null,
      balance: trac(i.balance), staked: trac(i.staked), infoAt: i.at ?? null };
  }).filter(r => r.validator !== false || r.dN > 0 || r.mine);
  const s1 = rows.map(r => r.d1), sN = rows.map(r => r.dN);
  for (const r of rows) {
    r.place1 = 1 + s1.filter(n => n > r.d1).length; r.placeN = 1 + sN.filter(n => n > r.dN).length;
    r.share1 = total1 ? r.d1 / total1 : 0; r.shareN = totalN ? r.dN / totalN : 0;
    r.silent = r.dN === 0;
  }
  rows.sort((a, b) => b.d1 - a.d1 || b.dN - a.dN || (Number(a.license) || 1e9) - (Number(b.license) || 1e9));
  const licenses = rows.filter(r => r.license !== null && r.license !== '').map(r => Number(r.license)).filter(Number.isFinite);
  const activeN = rows.filter(r => r.dN > 0);
  const hours = {};
  for (const [a, x] of v) hours[a] = x.hours;
  return {
    at: now, days, records: recordsN, newestAt: newest || null, validations1: total1, validationsN: totalN,
    coverHours: coverHours ?? null,
    validators: rows.length, active1: rows.filter(r => r.d1 > 0).length, activeN: activeN.length, silent: rows.filter(r => r.dN === 0).length,
    median1: median(rows.filter(r => r.d1 > 0).map(r => r.d1)), medianN: median(activeN.map(r => r.dN)),
    leader: rows[0] ? { address: rows[0].address, d1: rows[0].d1 } : null,
    licenses: { seen: new Set(licenses).size, max: licenses.length ? Math.max(...licenses) : null },
    rows, hours: { start: hourStart, step: HOUR, by: hours }, times,
  };
}
