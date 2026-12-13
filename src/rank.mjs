// The ranking: a pure function of the cached records, validator-info and my validators. No network.
// Validator = role validator by validator-info, or at least one validation in the window, or a license holder found by
// the holders scan. Place: 1 + the number of validators with a strictly larger count (equal counts share a place).
//
// Estimated earnings: the validator of a record gets a share of its fee (0.03 TNK). Per record type: an ordinary subnet
// record (type 12) gives the validator 50 % = 0.015 TNK; transfers (13) and Add/RemoveWriter (5, 6) give 75 % = 0.0225
// TNK. An estimate: it assumes the validator did not deploy the subnet (then it gets 75 % of type 12 too); other types
// are not priced. No balance cross-check: balances also move with transfers, and penalties come out of the stake.
//
// Active 4-hour blocks: the share of the complete 4-hour UTC blocks of the window (42 in 7 days) with at least one
// validation. A low-share validator can miss a block by chance: with λ validations a block on average, a block is empty
// with probability e^-λ (19 validations a day ≈ 4 % of blocks empty), shown as chanceEmpty.
import { DAY, HOUR } from './records.mjs';

export const FEE_RATES = { 12: 0.015, 13: 0.0225, 5: 0.0225, 6: 0.0225 };
export const BLOCK = 4 * HOUR;
export const earnOf = type => FEE_RATES[type] ?? 0;

const round4 = v => Math.round(v * 1e4) / 1e4;
export const median = a => { const s = [...a].sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };

/** "36552500000000000000" or "2.06e+24" (18 decimals) → TNK as a number. */
export function tnk(u) {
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
  // Complete 4-hour blocks inside the window and inside the data (blocks before the oldest record are not judged).
  const blockEnd = Math.floor(now / BLOCK) * BLOCK;
  let oldest = Infinity;
  for (const [at] of records.values()) if (at < oldest) oldest = at;
  const blockFrom = Math.max(blockEnd - (days * DAY) / BLOCK * BLOCK, Number.isFinite(oldest) ? Math.ceil(oldest / BLOCK) * BLOCK : blockEnd);
  const blocksTotal = Math.max(0, Math.round((blockEnd - blockFrom) / BLOCK));
  const v = new Map();
  let total1 = 0, totalN = 0, recordsN = 0, newest = 0, active1h = new Set();
  const times = Object.fromEntries(Object.keys(mine).map(a => [a, []]));
  for (const [at, va, type] of records.values()) {
    if (at < from || at > now + 60_000) continue;
    recordsN++; if (at > newest) newest = at;
    if (!va) continue;
    let x = v.get(va);
    if (!x) { x = { d1: 0, dN: 0, e1: 0, eN: 0, last: 0, blocks: new Set(), hours: new Array(bars).fill(0) }; v.set(va, x); }
    x.dN++; totalN++; x.eN += earnOf(type);
    if (at >= now - DAY) { x.d1++; total1++; x.e1 += earnOf(type); }
    if (at >= now - HOUR) active1h.add(va);
    if (at >= blockFrom && at < blockEnd) x.blocks.add(Math.floor((at - blockFrom) / BLOCK));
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
      earn1: round4(x?.e1 ?? 0), earnN: round4(x?.eN ?? 0),
      blocksActive: x?.blocks.size ?? 0, blocksTotal, activeBlocks: blocksTotal ? (x?.blocks.size ?? 0) / blocksTotal : null,
      chanceEmpty: blocksTotal && x?.dN ? Math.exp(-x.dN / blocksTotal) : null,
      balance: tnk(i.balance), staked: tnk(i.staked), infoAt: i.at ?? null };
  }).filter(r => r.validator !== false || r.dN > 0 || r.mine);
  const s1 = rows.map(r => r.d1), sN = rows.map(r => r.dN);
  for (const r of rows) {
    r.place1 = 1 + s1.filter(n => n > r.d1).length; r.placeN = 1 + sN.filter(n => n > r.dN).length;
    r.share1 = total1 ? r.d1 / total1 : 0; r.shareN = totalN ? r.dN / totalN : 0;
    r.silent = r.dN === 0;
  }
  // Network percentile of active blocks: the share of active validators with a lower or equal share (higher = better).
  const ab = rows.filter(r => r.dN > 0 && r.activeBlocks !== null).map(r => r.activeBlocks).sort((p, q) => p - q);
  for (const r of rows) {
    if (r.activeBlocks === null || !ab.length || !r.dN) { r.activeBlocksPct = null; continue; }
    let lo = 0, hi = ab.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ab[m] <= r.activeBlocks) lo = m + 1; else hi = m; }
    r.activeBlocksPct = Math.round((lo / ab.length) * 100);
  }
  rows.sort((a, b) => b.d1 - a.d1 || b.dN - a.dN || (Number(a.license) || 1e9) - (Number(b.license) || 1e9));
  const licenses = rows.filter(r => r.license !== null && r.license !== '').map(r => Number(r.license)).filter(Number.isFinite);
  const activeN = rows.filter(r => r.dN > 0);
  const hours = {};
  for (const [a, x] of v) hours[a] = x.hours;
  return {
    at: now, days, records: recordsN, newestAt: newest || null, validations1: total1, validationsN: totalN,
    coverHours: coverHours ?? null,
    validators: rows.length, active1h: active1h.size, active1: rows.filter(r => r.d1 > 0).length, blocksTotal, activeN: activeN.length, silent: rows.filter(r => r.dN === 0).length,
    median1: median(rows.filter(r => r.d1 > 0).map(r => r.d1)), medianN: median(activeN.map(r => r.dN)),
    leader: rows[0] ? { address: rows[0].address, d1: rows[0].d1 } : null,
    licenses: { seen: new Set(licenses).size, max: licenses.length ? Math.max(...licenses) : null },
    rows, hours: { start: hourStart, step: HOUR, by: hours }, times,
  };
}
