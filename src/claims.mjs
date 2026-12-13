// Signed names: a validator proves a name is its own by signing a challenge with its validator key.
//
// A Trac address is bech32m of the wallet's ed25519 public key (trac-crypto-api address.encode), and Trac wallets sign
// with plain ed25519 (trac-crypto-api signature.sign = sodium crypto_sign_detached over the message bytes). So the app
// checks the signature against the public key inside the address itself: no network, no key of anyone's on this side.
//
// 1. challenge(address, name) → a text with the address, the name, a one-time code and the date (valid 7 days).
// 2. The validator's owner signs exactly that text (UTF-8 bytes) with the validator's wallet, on their own machine.
// 3. verify(address, signature) → the name gets the check mark. Anyone can re-check: the text and signature are kept.
import { createPublicKey, randomBytes, verify as edVerify } from 'node:crypto';
import { checkAddress, publicKeyOf } from './address.mjs';
import { files, readJson, writeJson } from './store.mjs';

export const CHALLENGE_TTL = 7 * 24 * 3600_000;
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
const bad = (code, error, params = {}) => ({ ok: false, code, params, error });
export const cleanName = v => String(v ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>"\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);

export function loadClaims(data) {
  const c = readJson(files(data).claims, null);
  return { v: 1, names: c?.names && typeof c.names === 'object' ? c.names : {}, pending: c?.pending && typeof c.pending === 'object' ? c.pending : {} };
}
const save = (data, c) => writeJson(files(data).claims, c);

export const challengeText = ({ address, name, code, date }) =>
  `TracRank name claim\nAddress: ${address}\nName: ${name}\nCode: ${code}\nDate: ${date}\nI run this Trac validator and want it shown under this name.`;

/** Signature as 128 hex characters or base64 of 64 bytes → Buffer, or null. */
export function parseSignature(s) {
  const v = String(s ?? '').trim().replace(/^0x/i, '');
  if (/^[0-9a-f]{128}$/i.test(v)) return Buffer.from(v, 'hex');
  if (/^[A-Za-z0-9+/_-]{86}(==)?$/.test(v)) { const b = Buffer.from(v.replace(/-/g, '+').replace(/_/g, '/'), 'base64'); return b.length === 64 ? b : null; }
  return null;
}

/** true when `signature` is the ed25519 signature of `message` by the key inside `address`. */
export function checkSignature(address, message, signature) {
  const pub = publicKeyOf(address), sig = typeof signature === 'string' ? parseSignature(signature) : signature;
  if (!pub || !sig || sig.length !== 64) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, pub]), format: 'der', type: 'spki' });
    return edVerify(null, Buffer.from(message, 'utf8'), key, sig);
  } catch { return false; }
}

export function makeChallenge(data, address, name, now = Date.now()) {
  const c = checkAddress(address);
  if (!c.ok) return bad(c.code, c.error, c.params);
  const n = cleanName(name);
  if (n.length < 2) return bad('nameLength', 'Give a name of 2 to 32 characters.');
  const claims = loadClaims(data);
  for (const [a, p] of Object.entries(claims.pending)) if (now - p.at > CHALLENGE_TTL) delete claims.pending[a];
  const p = { name: n, code: randomBytes(8).toString('hex'), date: new Date(now).toISOString().slice(0, 10), at: now };
  claims.pending[c.address] = p;
  save(data, claims);
  return { ok: true, address: c.address, name: n, message: challengeText({ address: c.address, ...p }), validDays: 7 };
}

/** Checks the signature of the open challenge (or of a full message given with it) and keeps the verified name. */
export function verifyClaim(data, address, signature, { message = null, now = Date.now() } = {}) {
  const c = checkAddress(address);
  if (!c.ok) return bad(c.code, c.error, c.params);
  const sig = parseSignature(signature);
  if (!sig) return bad('sigFormat', 'The signature must be 128 hex characters (64 bytes) or base64.');
  const claims = loadClaims(data);
  let p = claims.pending[c.address];
  if (message) { // a signed text made by another TracRank: it must be a claim for this address, not older than 7 days
    const m = /^TracRank name claim\nAddress: (\S+)\nName: (.+)\nCode: ([0-9a-f]{16})\nDate: (\d{4}-\d{2}-\d{2})\n/.exec(String(message).replace(/\r\n/g, '\n'));
    if (!m || m[1] !== c.address) return bad('notClaim', 'This is not a TracRank name claim for this address.');
    if (now - Date.parse(m[4]) > CHALLENGE_TTL + 24 * 3600_000) return bad('claimOld', 'The claim is older than 7 days: make a new one.');
    p = { name: cleanName(m[2]), code: m[3], date: m[4], at: Date.parse(m[4]) };
  }
  if (!p) return bad('noClaim', 'No open claim for this address: make the text to sign first.');
  if (now - p.at > CHALLENGE_TTL + 24 * 3600_000) return bad('claimOld', 'The text to sign is older than 7 days: make a new one.');
  const text = challengeText({ address: c.address, ...p });
  if (!checkSignature(c.address, text, sig)) return bad('sigMismatch', 'The signature does not match this address: sign the exact text with the validator\'s own key.');
  claims.names[c.address] = { name: p.name, message: text, signature: sig.toString('hex'), at: now };
  delete claims.pending[c.address];
  save(data, claims);
  return { ok: true, address: c.address, name: p.name, verified: true };
}

export function removeClaim(data, address) {
  const c = checkAddress(address);
  if (!c.ok) return bad(c.code, c.error, c.params);
  const claims = loadClaims(data);
  const had = !!claims.names[c.address] || !!claims.pending[c.address];
  delete claims.names[c.address]; delete claims.pending[c.address];
  save(data, claims);
  return had ? { ok: true, removed: c.address } : bad('noName', 'No name for this address.');
}

/** { address: name } of the names whose signature still checks (re-checked on every read: the file proves itself). */
export function verifiedNames(data) {
  const out = {};
  for (const [a, x] of Object.entries(loadClaims(data).names)) if (x?.message && checkSignature(a, x.message, x.signature) && x.message.includes(`\nAddress: ${a}\n`)) out[a] = x.name;
  return out;
}
