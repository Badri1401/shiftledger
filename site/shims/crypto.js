// Passwords typed into the demo never leave the tab, so the browser's own PBKDF2 stands in for scrypt. SHA-256 is the real thing.
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer } from './globals.js';
const enc = new TextEncoder();
export default {
  randomUUID: () => crypto.randomUUID(),
  randomBytes: (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))),
  timingSafeEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
  createHash: () => { let s = ''; const h = { update: (x) => { s += x; return h; }, digest: () => Buffer.from(sha256(enc.encode(s))).toString('hex') }; return h; },
  scrypt: (pw, salt, len, opts, done) => crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']).then((k) => crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 50000 }, k, len * 8)).then((b) => done(null, Buffer.from(new Uint8Array(b))), done),
};
