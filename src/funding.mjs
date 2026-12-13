// "Probably one owner": validators that received TNK from the same wallet.
//
// For every validator the app reads, once, the newest page and the two oldest pages of its own records on the public
// explorer (up to 3 requests; the oldest pages hold how it was funded before it became a validator), and keeps the
// incoming transfers (type 13, to = the validator) in funding.json. The newest page is read again once a week for new
// top-ups. A few validators per pass, through the app's one request queue (at most one request a second), mine first.
//
// Groups: validators that got TNK from the same wallet, or from one another, are joined. A wallet that funded more
// than SHARED_SOURCE validators is an exchange, a bridge or a distributor, not an owner, and is left out.
// It is a hint, not proof: one owner may use several wallets, and two owners may buy on the same exchange.
import { DAY } from './records.mjs';
import { files, readJson, writeJson } from './store.mjs';
import { nickname } from './nickname.mjs';
import { tnk } from './rank.mjs';

export const FUNDING_TTL = 7 * DAY;
export const SHARED_SOURCE = 10;
export const PER_PASS = 30;        // requests a pass at most (about 30 s at one a second)
const KEEP_TRANSFERS = 40;
const TRANSFER = 13;

export function loadFunding(data) {
  const f = readJson(files(data).funding, null);
  return f?.v === 1 && f.by && typeof f.by === 'object' ? f : { v: 1, by: {} };
}

/** Incoming transfers in a page of the address's records: [id, from, trac, at]. */
const incoming = (address, list) => list.filter(t => t.type === TRANSFER && t.to === address && t.from && t.from !== address)
  .map(t => [t.id, t.from, tnk(t.am) ?? 0, t.at]);

/** Reads one validator: { entry, requests }. Throws on explorer errors (the caller stops for this pass). */
export async function scanOne(explorer, address, prev = null, now = Date.now()) {
  let requests = 0;
  const page = async off => { requests++; return explorer.addressPage(address, off); };
  const p0 = await page(0);
  const lists = [p0.list];
  const count = p0.count || p0.list.length;
  if (!prev?.first) { // the first read: also the two oldest pages
    if (count > 20) lists.push((await page(Math.max(20, count - 20))).list);
    if (count > 40) lists.push((await page(Math.max(20, count - 40))).list);
  }
  const seen = new Map((prev?.transfers ?? []).map(x => [x[0], x]));
  for (const l of lists) for (const x of incoming(address, l)) seen.set(x[0], x);
  const all = lists.flat().map(t => t.at).filter(Number.isFinite);
  const first = prev?.first ?? (count <= 60 || lists.length > 1 ? (all.length ? Math.min(...all) : null) : null);
  const transfers = [...seen.values()].sort((a, b) => a[3] - b[3]).slice(-KEEP_TRANSFERS);
  return { entry: { at: now, count, first, transfers }, requests };
}

/**
 * Tops funding.json up within a budget of requests: validators never read first (mine before the others, then in the
 * given order), then the ones read more than a week ago. Returns { scanned, requests, error }.
 */
export async function fundingStep(data, { explorer, addresses, mine = {}, budget = PER_PASS, now = Date.now(), log = () => {} }) {
  const fund = loadFunding(data);
  const due = addresses.filter(a => !fund.by[a] || now - fund.by[a].at >= FUNDING_TTL)
    .sort((a, b) => (fund.by[a] ? 1 : 0) - (fund.by[b] ? 1 : 0) || (mine[b] ? 1 : 0) - (mine[a] ? 1 : 0));
  let requests = 0, scanned = 0, error = null;
  for (const a of due) {
    if (requests + (fund.by[a] ? 1 : 3) > budget) break;
    try {
      const r = await scanOne(explorer, a, fund.by[a] ?? null, now);
      fund.by[a] = r.entry; requests += r.requests; scanned++;
    } catch (e) { error = e?.message ?? String(e); log(`funding: paused (${error})`); break; }
  }
  if (scanned) { fund.updated = now; writeJson(files(data).funding, fund); }
  return { scanned, requests, error, known: Object.keys(fund.by).length };
}

/**
 * Groups from the funding cache, for the validators in `addresses`.
 * Returns { groups: [{ id, name, source, members, via: [{ source, name, members }] }], byAddress: { address: id },
 *   shared: [{ source, name, validators }], scanned, of }.
 */
export function groupsOf(fund, addresses) {
  const inTable = new Set(addresses);
  const funded = new Map(); // source → Set(validators it funded)
  let scanned = 0;
  for (const a of addresses) {
    const e = fund.by?.[a];
    if (!e) continue;
    scanned++;
    for (const [, from] of e.transfers ?? []) {
      if (from === a) continue;
      if (!funded.has(from)) funded.set(from, new Set());
      funded.get(from).add(a);
    }
  }
  const shared = [], parent = new Map();
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const join = (x, y) => { for (const z of [x, y]) if (!parent.has(z)) parent.set(z, z); const a = find(x), b = find(y); if (a !== b) parent.set(a < b ? b : a, a < b ? a : b); };
  const links = [];
  for (const [src, set] of funded) {
    if (set.size > SHARED_SOURCE) { shared.push({ source: src, name: nickname(src), validators: set.size }); continue; }
    const list = [...set];
    if (inTable.has(src)) list.push(src);   // a validator that funded another one: the same owner, most likely
    if (list.length < 2) continue;
    for (let i = 1; i < list.length; i++) join(list[0], list[i]);
    links.push([src, set]);
  }
  const comps = new Map();
  for (const a of parent.keys()) { const r = find(a); if (!comps.has(r)) comps.set(r, new Set()); comps.get(r).add(a); }
  const groups = [], byAddress = {};
  for (const set of comps.values()) {
    const members = [...set].sort();
    if (members.length < 2) continue;
    const via = links.filter(([src, s]) => set.has([...s][0])).map(([src, s]) => ({ source: src, name: nickname(src),
      members: [...s, ...(inTable.has(src) ? [src] : [])].filter((x, i, arr) => arr.indexOf(x) === i).sort() }))
      .sort((x, y) => y.members.length - x.members.length || (x.source < y.source ? -1 : 1));
    const source = via[0]?.source ?? members[0];
    const id = 'g-' + source.slice(5, 15);
    groups.push({ id, name: nickname(source), source, members, via });
    for (const m of members) byAddress[m] = id;
  }
  groups.sort((x, y) => y.members.length - x.members.length || (x.id < y.id ? -1 : 1));
  shared.sort((x, y) => y.validators - x.validators);
  return { groups, byAddress, shared, scanned, of: addresses.length };
}
