// Trac mainnet addresses: bech32 / bech32m with the prefix "trac". The checksum is checked here, so a typo is caught
// before it is saved or looked up.
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const BECH32 = 1, BECH32M = 0x2bc830a3;
export const HRP = 'trac';

function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i];
  }
  return chk >>> 0;
}

const expand = hrp => [...[...hrp].map(c => c.charCodeAt(0) >> 5), 0, ...[...hrp].map(c => c.charCodeAt(0) & 31)];

const bad = (code, error, params = {}) => ({ ok: false, code, params, error });

/** { ok: true, address } in lower case, or { ok: false, code, params, error } (error in plain English words). */
export function checkAddress(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return bad('empty', 'Enter a trac1… address.');
  if (raw.length > 120) return bad('tooLong', 'This is too long for a Trac address.');
  if (raw !== raw.toLowerCase() && raw !== raw.toUpperCase()) return bad('mixedCase', 'Mixed upper and lower case: copy the address again.');
  const a = raw.toLowerCase();
  const sep = a.lastIndexOf('1');
  const hrp = sep > 0 ? a.slice(0, sep) : '';
  if (hrp === 'testtrac') return bad('testnet', 'This is a testnet address (testtrac1…). TracRank covers the Trac mainnet (trac1…).');
  if (hrp !== HRP) return bad('notMainnet', 'A Trac mainnet address starts with trac1.');
  const body = a.slice(sep + 1);
  if (body.length < 7) return bad('tooShort', 'This address is too short.');
  const values = [];
  for (const c of body) {
    const v = CHARSET.indexOf(c);
    if (v < 0) return bad('badChar', `The character "${c}" cannot be in a Trac address.`, { c });
    values.push(v);
  }
  const sum = polymod([...expand(hrp), ...values]);
  if (sum !== BECH32 && sum !== BECH32M) return bad('checksum', 'The checksum does not match: one character is wrong.');
  return { ok: true, address: a };
}

/** bech32m trac1… address of a 32-byte public key (the reverse of publicKeyOf; used for synthetic test data). */
export function encodeAddress(pub) {
  const words = [];
  let acc = 0, bits = 0;
  for (const b of pub) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { bits -= 5; words.push((acc >> bits) & 31); } acc &= (1 << bits) - 1; }
  if (bits) words.push((acc << (5 - bits)) & 31);
  const mod = polymod([...expand(HRP), ...words, 0, 0, 0, 0, 0, 0]) ^ BECH32M;
  return HRP + '1' + [...words, ...[0, 1, 2, 3, 4, 5].map(i => (mod >>> (5 * (5 - i))) & 31)].map(w => CHARSET[w]).join('');
}

export const shortAddress = a => (a && a.length > 22 ? a.slice(0, 10) + '…' + a.slice(-6) : a ?? '');
export const explorerLink = a => `https://explorer.trac.network/address/${a}`;

/**
 * The 32-byte ed25519 public key inside a trac1… address (Trac addresses are bech32m of the wallet's public key,
 * as in trac-crypto-api address.encode). null when the address is not valid or does not hold 32 bytes.
 */
export function publicKeyOf(address) {
  const c = checkAddress(address);
  if (!c.ok) return null;
  const body = c.address.slice(c.address.lastIndexOf('1') + 1, -6);
  let acc = 0, bits = 0;
  const out = [];
  for (const ch of body) {
    acc = (acc << 5) | CHARSET.indexOf(ch); bits += 5;
    while (bits >= 8) { bits -= 8; out.push((acc >>> bits) & 0xff); }
    acc &= (1 << bits) - 1;
  }
  if (bits >= 5 || acc !== 0 || out.length !== 32) return null;
  return Buffer.from(out);
}
