// 0.3.0 identity: nicknames, verified names (ed25519 signature of the validator key), owner groups from funding, tags.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeAddress, publicKeyOf } from '../src/address.mjs';
import { nickname } from '../src/nickname.mjs';
import { checkSignature, makeChallenge, verifiedNames, verifyClaim, parseSignature } from '../src/claims.mjs';
import { fundingStep, groupsOf, scanOne, SHARED_SOURCE } from '../src/funding.mjs';
import { A1, A2, A3, A4, fakeAddress, tmpData } from './fixtures.mjs';

// A vector made with trac-crypto-api 2.x (a throwaway key made for this test): address.encode('trac', pk), sign(text, sk).
const V = JSON.parse(readFileSync(new URL('./vector.json', import.meta.url), 'utf8'));

const encodeTrac = encodeAddress;

test('nicknames: two words from the address, the same every time, different for different addresses', () => {
  assert.equal(nickname(A1), nickname(A1));
  assert.match(nickname(A1), /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  assert.equal(new Set([A1, A2, A3, A4].map(nickname)).size, 4);
});

test('signatures: a trac-crypto-api signature checks; another text or address does not', () => {
  assert.equal(publicKeyOf(V.address).length, 32);
  assert.equal(checkSignature(V.address, V.msg, V.sig), true);
  assert.equal(checkSignature(V.address, V.msg + ' ', V.sig), false);
  assert.equal(checkSignature(A1, V.msg, V.sig), false);
  assert.equal(parseSignature(Buffer.from(V.sig, 'hex').toString('base64')).toString('hex'), V.sig);
  assert.equal(parseSignature('xyz'), null);
});

test('claims: challenge → signature by the key inside the address → verified name; a wrong key is refused', () => {
  const data = tmpData('vr-claim-');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const address = encodeTrac(pub);
  assert.equal(publicKeyOf(address).toString('hex'), pub.toString('hex'));
  const ch = makeChallenge(data, address, '  Orca <b>Node</b> ');
  assert.equal(ch.ok, true); assert.equal(ch.name, 'Orca bNode/b');
  const other = generateKeyPairSync('ed25519');
  assert.equal(verifyClaim(data, address, sign(null, Buffer.from(ch.message), other.privateKey).toString('hex')).ok, false);
  const ok = verifyClaim(data, address, sign(null, Buffer.from(ch.message), privateKey).toString('hex'));
  assert.equal(ok.ok, true);
  assert.deepEqual(verifiedNames(data), { [address]: 'Orca bNode/b' });
  // a text made by another TracRank, with its message
  const data2 = tmpData('vr-claim2-');
  assert.equal(verifyClaim(data2, V.address, V.sig, { message: V.msg, now: Date.parse('2026-12-12T00:00:00Z') }).ok, true);
  assert.equal(verifyClaim(data2, V.address, V.sig, { message: V.msg, now: Date.parse('2027-01-12T00:00:00Z') }).ok, false);
});

const T = (id, from, to, am = '5000000000000000000', at = 1_700_000_000_000 + id) => ({ id, at, type: 13, from, to, am, va: '' });
function fakeAddr(pages) {
  const calls = [];
  return { calls, async addressPage(a, off) { calls.push([a, off]); const l = pages[a] ?? []; return { count: l.length, list: l.slice(off, off + 20) }; } };
}

test('funding: newest and oldest pages read once; groups by a shared source; a big distributor is left out', async () => {
  const W = fakeAddress('funder'); // one owner's wallet (synthetic)
  const D = fakeAddress('distributor'); // funds everyone (synthetic)
  const many = Array.from({ length: SHARED_SOURCE + 1 }, (_, i) => encodeTrac(Buffer.alloc(32, i + 1)));
  const filler = (n, a) => Array.from({ length: n }, (_, i) => ({ id: 10_000 - i, at: 1_800_000_000_000 - i, type: 12, from: 'trac1other', to: '', am: '', va: a }));
  const pages = {
    [A1]: [...filler(70, A1), T(3, W, A1), T(2, D, A1)],    // 72 records: the transfers are on the oldest page
    [A2]: [T(5, W, A2), T(4, D, A2)],
    [A3]: [T(6, A2, A3)],                                   // funded by another validator
    [A4]: [T(7, D, A4)],
  };
  for (const m of many) pages[m] = [T(8, D, m)];
  const ex = fakeAddr(pages);
  const one = await scanOne(ex, A1);
  assert.equal(one.requests, 3); assert.deepEqual(one.entry.transfers.map(x => x[1]).sort(), [D, W].sort());
  const data = tmpData('vr-fund-');
  const all = [A1, A2, A3, A4, ...many];
  let r = await fundingStep(data, { explorer: ex, addresses: all, budget: 5 });
  assert.ok(r.requests <= 5);
  for (let i = 0; i < 10; i++) r = await fundingStep(data, { explorer: ex, addresses: all, budget: 30 });
  assert.equal(r.known, all.length);
  const { loadFunding } = await import('../src/funding.mjs');
  const G = groupsOf(loadFunding(data), all);
  assert.equal(G.groups.length, 1);
  assert.deepEqual(G.groups[0].members, [A1, A2, A3].sort());
  assert.equal(G.byAddress[A4], undefined);
  assert.equal(G.shared[0].source, D);
  assert.equal(G.groups[0].name, nickname(W));
});
