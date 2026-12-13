// Careful client of the public Trac mainnet explorer (explorer.trac.network/api). GET only, read-only.
// One request at a time through one queue (so one keep-alive connection), at most one every spacingMs
// (default 1 s: one a second; the explorer answers 429 at about 80 requests in 30 s).
// On 429: pause 60 s and slow down ×1.25 (to one every 3 s at most). Network errors and 5xx: a few retries with back-off.
export const MAINNET_API = 'https://explorer.trac.network/api';
export const PAGE = 20;            // the explorer gives at most 20 items per request
export const VERSION = '0.4.0';
export const REPO = 'https://github.com/btcthc/validator-rank';
export const USER_AGENT = `validator-rank/${VERSION} (+${REPO}; AgentHub app, read-only)`;
const MAX_BYTES = 2 * 1024 * 1024;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const parseList = (b, k) => { const v = typeof b?.[k] === 'string' ? JSON.parse(b[k]) : b?.[k]; return Array.isArray(v) ? v : []; };

/** Plain reason for a failed request: "timeout", "HTTP 429", "offline (ENOTFOUND)". */
export function reason(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout';
  if (/^HTTP \d+/.test(error?.message ?? '')) return error.message;
  const code = error?.cause?.code ?? error?.code;
  if (code) return `offline (${code})`;
  return String(error?.message ?? error).slice(0, 80);
}

export function createExplorer({ api = MAINNET_API, spacingMs = 1000, maxSpacingMs = 3000, retries = 4, pause429Ms = 60_000,
  fetcher = fetch, log = () => {}, sleeper = sleep } = {}) {
  let last = 0, queue = Promise.resolve();
  const stats = { requests: 0, limited: 0, failed: 0, spacingMs, lastOkAt: null, lastError: null };

  async function once(p) {
    for (let attempt = 1; ; attempt++) {
      const wait = last + stats.spacingMs - Date.now();
      if (wait > 0) await sleeper(wait);
      last = Date.now(); stats.requests++;
      try {
        const r = await fetcher(api + p, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30_000),
          headers: { accept: 'application/json', 'user-agent': USER_AGENT } });
        if (r.status === 429) {
          stats.limited++; stats.spacingMs = Math.min(maxSpacingMs, Math.round(stats.spacingMs * 1.25));
          log(`explorer: 429, pause ${pause429Ms / 1000} s, then one request every ${stats.spacingMs} ms`);
          await sleeper(pause429Ms);
          if (attempt > retries) throw new Error('HTTP 429');
          continue;
        }
        const text = await r.text();
        if (text.length > MAX_BYTES) throw Object.assign(new Error('answer too large'), { fatal: true });
        if (r.status >= 500) throw new Error('HTTP ' + r.status);
        if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { fatal: true });
        const body = JSON.parse(text);
        stats.lastOkAt = Date.now(); stats.lastError = null;
        return body;
      } catch (e) {
        if (e.fatal || attempt > retries) { stats.failed++; stats.lastError = reason(e); throw e; }
        const back = Math.min(60_000, 2000 * 2 ** (attempt - 1));
        log(`explorer: ${reason(e)}, retry ${attempt}/${retries} in ${back / 1000} s`);
        await sleeper(back);
      }
    }
  }
  // Everything goes through one queue: never two requests at once.
  const get = p => { const run = queue.then(() => once(p)); queue = run.catch(() => {}); return run; };

  return {
    stats,
    get,
    /** A page of the network's records (or of one address), newest first: [{ id, at, va, type }]. */
    async records({ offset = 0, address = null } = {}) {
      const b = await get(`/transactions?offset=${offset}&max=${PAGE}` + (address ? '&address=' + encodeURIComponent(address) : ''));
      return { count: Number(b?.count) || null, list: parseList(b, 'transactions').map(t => ({
        id: Number(t.id), at: Date.parse(t.createdAt), va: typeof t.va === 'string' ? t.va : '', type: Number(t.type) || 0 })) };
    },
    /** A page of one address's records with the transfer fields, newest first: from (who sent the record), to, am (TNK). */
    async addressPage(address, offset = 0) {
      const b = await get(`/transactions?offset=${offset}&max=${PAGE}&address=` + encodeURIComponent(address));
      return { count: Number(b?.count) || 0, list: parseList(b, 'transactions').map(t => ({
        id: Number(t.id), at: Date.parse(t.createdAt), type: Number(t.type) || 0, from: String(t.address ?? ''),
        to: typeof t.to === 'string' ? t.to : '', am: typeof t.am === 'string' ? t.am : '', va: typeof t.va === 'string' ? t.va : '' })) };
    },
    /** A page of holders: { list: [address], next, count }. */
    async holders(offset = 0) {
      const b = await get(`/holders?offset=${offset}&max=${PAGE}`);
      const l = parseList(b, 'holders');
      return { list: l.map(h => String(h.address ?? '')).filter(Boolean), next: Number(b?.nextOffset) || offset + l.length, count: Number(b?.count) || null };
    },
    /** Role, license, balance and stake of an address. */
    async info(address) {
      const b = await get('/validator-info?address=' + encodeURIComponent(address));
      return { validator: b?.isValidator === true, whitelisted: b?.isWhitelisted === true, indexer: b?.isIndexer === true,
        license: b?.license == null ? null : String(b.license), balance: b?.balance == null ? null : String(b.balance),
        staked: b?.stakedBalance == null ? null : String(b.stakedBalance) };
    },
  };
}
