// The few Node globals the server files use.
const hex = (u) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
export class Buffer extends Uint8Array {
  static from(v, enc) { return super.from(enc === 'hex' ? v.match(/../g).map((x) => parseInt(x, 16)) : typeof v === 'string' ? new TextEncoder().encode(v) : v); }
  toString(enc) { return enc === 'hex' ? hex(this) : enc === 'base64url' ? btoa(String.fromCharCode(...this)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : new TextDecoder().decode(this); }
}
export const process = { env: { DEMO: '1', DB_PATH: ':memory:' } };
