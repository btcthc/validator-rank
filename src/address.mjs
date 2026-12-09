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

/** { ok: true, address } in lower case, or { ok: false, error } in plain words. */
export function checkAddress(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return { ok: false, error: 'Enter a trac1… address.' };
  if (raw.length > 120) return { ok: false, error: 'This is too long for a Trac address.' };
  if (raw !== raw.toLowerCase() && raw !== raw.toUpperCase()) return { ok: false, error: 'Mixed upper and lower case: copy the address again.' };
  const a = raw.toLowerCase();
  const sep = a.lastIndexOf('1');
  const hrp = sep > 0 ? a.slice(0, sep) : '';
  if (hrp === 'testtrac') return { ok: false, error: 'This is a testnet address (testtrac1…). Trac Validator Rank covers the Trac mainnet (trac1…).' };
  if (hrp !== HRP) return { ok: false, error: 'A Trac mainnet address starts with trac1.' };
  const body = a.slice(sep + 1);
  if (body.length < 7) return { ok: false, error: 'This address is too short.' };
  const values = [];
  for (const c of body) {
    const v = CHARSET.indexOf(c);
    if (v < 0) return { ok: false, error: `The character "${c}" cannot be in a Trac address.` };
    values.push(v);
  }
  const sum = polymod([...expand(hrp), ...values]);
  if (sum !== BECH32 && sum !== BECH32M) return { ok: false, error: 'The checksum does not match: one character is wrong.' };
  return { ok: true, address: a };
}

export const shortAddress = a => (a && a.length > 22 ? a.slice(0, 10) + '…' + a.slice(-6) : a ?? '');
export const explorerLink = a => `https://explorer.trac.network/address/${a}`;
