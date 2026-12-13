// Synthetic addresses (bech32m of made-up public keys, nobody's wallet) and a fake explorer that serves a made-up network.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { encodeAddress } from '../src/address.mjs';

/** A temporary data folder, removed when the test file ends. */
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
export function tmpData(prefix = 'vr-') { const d = mkdtempSync(join(tmpdir(), prefix)); made.push(d); return d; }

export const fakeAddress = seed => encodeAddress(createHash('sha256').update('tracrank-synthetic:' + seed).digest());
export const [A1, A2, A3, A4] = [1, 2, 3, 4].map(fakeAddress);
export const MIN = 60_000, HOUR = 3600_000, DAY = 24 * HOUR;

/** Records newest first, ids dense: one record every `every` ms back from `now`, validators taking turns. */
export function makeNetwork({ now, count, every = 2 * MIN, vas = [A1, A2, A3] }) {
  const list = [];
  for (let i = 0; i < count; i++) list.push({ id: 100_000 + count - i, at: now - i * every, va: vas[i % vas.length], type: 12 });
  return list;
}

export function fakeExplorer(net, { info = {}, holders = [], failAt = null } = {}) {
  const calls = [];
  return {
    calls, stats: { requests: 0, limited: 0, spacingMs: 0 },
    async records({ offset = 0, address = null } = {}) {
      calls.push(['records', offset, address]);
      if (failAt !== null && calls.length >= failAt) throw new Error('HTTP 503');
      if (net.glitch) { const g = net.glitch(offset, calls.length); if (g) return g; } // a test may inject an empty or short page
      const src = address ? net.list.filter(r => r.va === address) : net.list;
      return { count: src.length, list: src.slice(offset, offset + 20) };
    },
    async info(a) { calls.push(['info', a]); return info[a] ?? { validator: false, whitelisted: false, indexer: false, license: null, balance: '0', staked: '0' }; },
    async holders(offset = 0) { calls.push(['holders', offset]); return { list: holders.slice(offset, offset + 20), next: offset + 20, count: holders.length }; },
  };
}
