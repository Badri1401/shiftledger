import { html, useState, useEffect, useRef, useLayoutEffect } from './vendor/preact.js';
export { html, useState, useEffect, useRef, useLayoutEffect };

const view = new URLSearchParams(location.search).get('view') || ''; // set only inside the demo's side-by-side preview
if (view) document.documentElement.classList.add('framed');
export const streamUrl = 'api/stream' + (view ? '?view=' + encodeURIComponent(view) : '');
export async function api(method, url, body) {
  let r;
  try { r = await fetch('api' + url, { method, headers: { 'x-app': '1', ...(view && { 'x-view': view }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); }
  catch { throw new Error('Can’t reach the server. Check your connection and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Try again.'), { code: j.code, status: r.status });
  return j;
}

/** On the free cloud version the slow password work happens here, so the password itself never leaves the device. */
export async function secret(boot, email, pw) {
  if (!boot.cloud) return pw; const b = (s) => new TextEncoder().encode(s);
  const k = await crypto.subtle.importKey('raw', b(pw.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']), bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b('shiftledger:' + email.trim().toLowerCase()), iterations: 600000 }, k, 256);
  return 'k1.' + btoa(String.fromCharCode(...new Uint8Array(bits))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const newSecret = (boot, email, pw) => { if (pw.length < 10) throw new Error('Use a password of at least 10 characters.'); return secret(boot, email, pw); };

// ---- Dates: plain YYYY-MM-DD strings, always in the institution's time zone ----
export const DAY = 864e5, ms = (d) => Date.parse(d + 'T00:00:00Z'), iso = (t) => new Date(t).toISOString().slice(0, 10), add = (d, n) => iso(ms(d) + n * DAY);
const df = (o) => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }); return (d) => f.format(ms(d)); };
export const dayName = df({ weekday: 'short', day: 'numeric', month: 'short' }), longDay = df({ weekday: 'long', day: 'numeric', month: 'long' }), monthName = df({ month: 'long', year: 'numeric' }), dated = df({ day: 'numeric', month: 'short', year: 'numeric' });
const clock = (m) => [`${(Math.floor(m / 60) + 11) % 12 + 1}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''}`, m < 720 ? 'AM' : 'PM'];
export const times = (d) => { const a = clock(d.start), b = clock(d.end); return a[1] === b[1] ? `${a[0]} – ${b[0]} ${b[1]}` : `${a.join(' ')} – ${b.join(' ')}`; };
export const lengthOf = (s) => ((s.end - s.start) + 1440) % 1440;
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const hrs = (m) => plural(Math.round(m / 6) / 10, 'hour');
export const until = (t) => { const m = Math.max(1, Math.round(t / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m / 60); return d >= 2 ? plural(d, 'day') : h >= 1 ? plural(h, 'hour') + (h < 6 && m % 60 ? ` ${m % 60} min` : '') : plural(m, 'minute'); };
let skew = 0;
export const setServerNow = (t) => { skew = t - Date.now(); };
export const serverNow = () => Date.now() + skew;
export const wallNow = (tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(serverNow()).map((x) => [x.type, x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); };
export const stamp = (t, tz) => new Date(t).toLocaleString('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/ (am|pm)/, (x) => x.toUpperCase());

// ---- Icons ----
const P = {
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', duties: 'M4 7h2M4 12h2M4 17h2M10 7h10M10 12h10M10 17h10', ledger: 'M12 4v16M4 8h5v4H4zM15 12h5v4h-5z', me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-4 3.5-6 8-6s8 2 8 6',
  admin: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', bell: 'M6 9a6 6 0 0 1 12 0c0 6 2 7 2 8H4c0-1 2-2 2-8M10 21h4', moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5', sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', x: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14', tick: 'M5 12.5l4.5 4.5L19 7.5', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1',
};
export const Icon = ({ n, c = '' }) => html`<svg class=${'i ' + c} viewBox="0 0 24 24" aria-hidden="true"><path d=${P[n]} /></svg>`;

// ---- Feedback ----
let sayFn = () => {};
export const say = (title, body = '', ok = true) => sayFn({ title, body, ok, id: Math.random() });
export function Toast() {
  const [t, set] = useState(null), ref = useRef();
  useEffect(() => { sayFn = set; }, []);
  useEffect(() => {
    if (!t) return; const el = ref.current;
    if (el?.showPopover) { try { el.hidePopover(); } catch {} el.showPopover(); } // above any open sheet
    const x = setTimeout(() => set(null), t.body ? 5500 : 3200); return () => clearTimeout(x);
  }, [t]);
  return html`<div class="toast" popover="manual" ref=${ref} role="status" aria-live="polite">${t && html`<div key=${t.id}>${t.ok && html`<${Icon} n="tick" c="tick" />`}<span><b>${t.title}</b>${t.body}</span></div>`}</div>`;
}
/** A button that shows it is working, blocks double taps, and reports a failure where the person is looking. */
export function Btn({ run, kind = '', children, onErr, disabled, ...rest }) {
  const [busy, set] = useState(false), alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const go = async (e) => { e.preventDefault(); if (busy) return; set(true); try { await run(e); } catch (x) { onErr ? onErr(x) : say(x.message, '', false); } finally { if (alive.current) set(false); } };
  return html`<button type="button" class=${`btn ${kind} ${busy ? 'busy' : ''}`} aria-busy=${busy} disabled=${disabled} onClick=${go} ...${rest}>${children}</button>`;
}
export function Sheet({ title, onClose, children, cls = '' }) {
  const ref = useRef();
  const close = () => { const d = ref.current; if (!d || d.classList.contains('bye')) return; d.classList.add('bye'); setTimeout(() => { d.close(); onClose(); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 130); };
  useLayoutEffect(() => { const d = ref.current; d.showModal(); d.querySelector('h2').focus(); document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  return html`<dialog ref=${ref} class=${cls} aria-label=${title} onCancel=${(e) => { e.preventDefault(); close(); }} onClick=${(e) => e.target === ref.current && close()}>
    <div class="sheet"><header><h2 tabindex="-1">${title}</h2><button class="icon" type="button" aria-label="Close" onClick=${close}><${Icon} n="x" /></button></header>${typeof children === 'function' ? children(close) : children}</div></dialog>`;
}
export function useData(url, v) {
  const [s, set] = useState({ data: null, err: null });
  useEffect(() => { let on = true; api('GET', url).then((data) => on && set({ data, err: null }), (err) => on && set((o) => ({ ...o, err }))); return () => { on = false; }; }, [url, v]);
  return s;
}
export function useMedia(q) { const m = matchMedia(q), [on, set] = useState(m.matches); useEffect(() => { const f = () => set(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]); return on; }
export const Seg = ({ label, value, set, items }) => html`<div class="seg" role="group" aria-label=${label} style=${{ '--n': items.length, '--i': items.findIndex((x) => x[0] === value) }}><i></i>${items.map(([k, l, n]) => html`<button type="button" key=${k} aria-pressed=${k === value} onClick=${() => set(k)}>${l}${n > 0 && html` <span class="count">${n}<span class="sr"> waiting</span></span>`}</button>`)}</div>`;
export const Loading = ({ err }) => html`<p class="empty">${err ? err.message : 'Loading…'}</p>`;
export function useTheme() { const [, set] = useState(0); useEffect(() => { const f = () => set((x) => x + 1); addEventListener('themechange', f); return () => removeEventListener('themechange', f); }, []); return window.theme; }
export const go = (hash) => { location.hash = hash; };
