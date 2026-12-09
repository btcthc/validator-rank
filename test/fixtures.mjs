// Public mainnet addresses from the explorer, used as test data, and a fake explorer that serves a made-up network.
export const A1 = 'trac1vnrkf3hj3jlr9ysw7qkgejpz5mmpuqv6ypnzmlzcj26n64yl8lksuj63u2';
export const A2 = 'trac1kn5wna6r4avra6akfkqrfsf0kwdqvcr9m2a9q33j70annh4mwtcqr6e352';
export const A3 = 'trac1c7y6x8ye3z7j83hsf9gd7xehwrzywaspguxgc83hepkd5269j5rs0azxpv';
export const A4 = 'trac1gmqxcjhttm0d8dwnazk68ezd7cd2q3k0j7zgw8gqjww5zjqkzsgsvdcsju';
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
      const src = address ? net.list.filter(r => r.va === address) : net.list;
      return { count: src.length, list: src.slice(offset, offset + 20) };
    },
    async info(a) { calls.push(['info', a]); return info[a] ?? { validator: false, whitelisted: false, indexer: false, license: null, balance: '0', staked: '0' }; },
    async holders(offset = 0) { calls.push(['holders', offset]); return { list: holders.slice(offset, offset + 20), next: offset + 20, count: holders.length }; },
  };
}
