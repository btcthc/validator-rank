// The network's records of the last days, kept on disk in a compact form and topped up with as few requests as
// possible. Each record: id → [at (ms), validator address or '', type].
//
// Head: read the newest pages until they meet the newest cached record (a few pages every pass).
// Tail: while the cache does not reach back over the whole window yet, read older pages from just below the oldest
// cached record (a limited number of pages per pass, so the first fill is spread out and resumes after a restart).
// New records arriving while reading only shift pages back: a record is seen twice (kept once by id), never skipped.
export const HOUR = 3600_000, DAY = 24 * HOUR;
export const WINDOW_DAYS = 7;
export const KEEP_MS = 8 * DAY + 2 * HOUR; // 7 days + the day before, for the places a day ago

/** Disk form: { v: 1, syncedAt, covered, addrs: [...], rows: [[id, atSeconds, vaIndex, type]] } ↔ memory form. */
export function decode(disk) {
  const map = new Map();
  if (disk?.v === 1 && Array.isArray(disk.rows)) {
    const addrs = Array.isArray(disk.addrs) ? disk.addrs : [];
    for (const [id, s, vi, type] of disk.rows) map.set(id, [s * 1000, vi >= 0 ? addrs[vi] ?? '' : '', type]);
  } else if (disk && typeof disk.records === 'object') {
    // the prototype's form: { records: { id: [at, va, type] } }
    for (const [id, v] of Object.entries(disk.records)) if (Array.isArray(v)) map.set(Number(id), [Number(v[0]), String(v[1] ?? ''), Number(v[2]) || 0]);
  }
  return { map, syncedAt: disk?.syncedAt ?? null, covered: disk?.v === 1 ? !!disk.covered : false };
}

export function encode(cache) {
  const addrs = [], index = new Map();
  const rows = [...cache.map.entries()].sort((a, b) => a[0] - b[0]).map(([id, [at, va, type]]) => {
    let vi = -1;
    if (va) { vi = index.get(va); if (vi === undefined) { vi = addrs.length; addrs.push(va); index.set(va, vi); } }
    return [id, Math.round(at / 1000), vi, type];
  });
  return { v: 1, syncedAt: cache.syncedAt, covered: cache.covered, addrs, rows };
}

const add = (map, r) => { if (Number.isFinite(r.id) && Number.isFinite(r.at)) map.set(r.id, [r.at, r.va, r.type]); };
const bounds = map => { let lo = Infinity, hi = -Infinity, oldest = Infinity; for (const [id, v] of map) { if (id < lo) lo = id; if (id > hi) hi = id; if (v[0] < oldest) oldest = v[0]; } return { lo, hi, oldest }; };

/**
 * Top the cache up. Returns { headPages, tailPages, covered, newRecords }. Throws only when the head could not be read
 * (the cache is then left as it was).
 */
export async function syncRecords(cache, { explorer, now = Date.now(), days = WINDOW_DAYS, maxHead = 2000, maxTail = 240, log = () => {} }) {
  const from = now - days * DAY;
  const before = cache.map.size;
  const { hi: top } = bounds(cache.map);
  const fresh = new Map();
  let offset = 0, headPages = 0, joined = false, reached = false, ended = false;
  const headLimit = Number.isFinite(top) ? maxHead : maxTail; // the first fill is spread over several passes
  while (headPages < headLimit) {
    const { list } = await explorer.records({ offset });
    headPages++;
    list.forEach(r => add(fresh, r));
    if (!list.length || list.length < 20) { ended = true; break; }
    if (Number.isFinite(top) && Math.min(...list.map(r => r.id)) <= top) { joined = true; break; }
    if (Math.min(...list.map(r => r.at)) < from) { reached = true; break; }
    offset += 20;
  }
  if (Number.isFinite(top) && !joined && !reached && !ended) {
    log(`records: the newest pages did not reach the cache in ${headPages} pages; starting the cache over from them`);
    cache.map.clear(); cache.covered = false;
  }
  for (const [id, v] of fresh) cache.map.set(id, v);
  if (reached || ended) cache.covered = true;

  // Tail: fill the window backwards, a limited number of pages per pass.
  let tailPages = 0;
  if (!cache.covered && Number.isFinite(top)) { // the first fill's head pass already used this pass's pages
    let { lo, oldest } = bounds(cache.map);
    let off = Math.max(0, cache.map.size - 1);
    try {
      while (tailPages < maxTail && oldest >= from) {
        const { list } = await explorer.records({ offset: off });
        tailPages++;
        if (!list.length) { cache.covered = true; break; }
        const maxId = Math.max(...list.map(r => r.id));
        if (maxId < lo - 1) { off = Math.max(0, off - Math.min(off, lo - 1 - maxId)); continue; } // a gap: step back (ids are dense)
        list.forEach(r => add(cache.map, r));
        ({ lo, oldest } = bounds(cache.map));
        if (list.length < 20) { cache.covered = true; break; }
        off += 20;
      }
      if (oldest < from) cache.covered = true;
    } catch (e) {
      log(`records: older pages paused (${e.message}); they continue next pass`);
    }
    if (tailPages) log(`records: ${tailPages} older pages, back to ${new Date(oldest).toISOString()}`);
  }
  for (const [id, v] of cache.map) if (v[0] < now - KEEP_MS) cache.map.delete(id);
  cache.syncedAt = now;
  return { headPages, tailPages, covered: cache.covered, newRecords: cache.map.size - before };
}

/** How far back the cache reaches, in hours (for "data covers N h of 168"). */
export function coverHours(cache, now = Date.now()) {
  const { oldest } = bounds(cache.map);
  return Number.isFinite(oldest) ? Math.max(0, (now - oldest) / HOUR) : 0;
}
