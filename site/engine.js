// Runs the real files in server/ inside the page, on made-up doctors. Everything is in memory and gone after a reload.
import { app } from '../server/app.js';
import { tick } from '../server/duties.js';
import { seed } from '../scripts/seed.js';

await seed();
setInterval(tick, 10e3);
const jar = new Map(); // one cookie jar for the whole demo
export async function request(r) { const out = await app.request({ ...r, headers: { ...r.headers, cookie: [...jar].map((c) => c.join('=')).join('; ') } }); for (const [k, v] of out.cookies) v ? jar.set(k, v) : jar.delete(k); return out; }

/** Points a window's own network calls at the engine, so the front end runs unchanged. */
export function install(win, ask) {
  const inApi = (x) => { const u = new URL(x, win.location.href), i = u.pathname.lastIndexOf('/api/'); return u.origin === win.location.origin && i >= 0 ? u.pathname.slice(i) + u.search : null; }, real = win.fetch.bind(win);
  win.fetch = async (x, init = {}) => { const url = inApi(x); if (!url) return real(x, init); const r = await ask({ method: init.method, url, headers: init.headers, body: init.body }); return new win.Response(r.body, { status: r.status, headers: r.headers }); };
  win.EventSource = class extends win.EventTarget {
    constructor(x) { super(); this.r = ask({ url: inApi(x), onData: (t) => { const m = /^event: (.*)\ndata: (.*)\n/.exec(t); if (m && !this.off) win.setTimeout(() => this.dispatchEvent(new win.MessageEvent(m[1], { data: m[2] }))); } }); this.r.then(() => this.onopen?.()); }
    close() { this.off = true; this.r.then((r) => r.close()); }
  };
  win.document.addEventListener('click', async (e) => {
    const a = e.target.closest?.('a[download]'), url = a && inApi(a.href); if (!url) return; e.preventDefault();
    const r = await ask({ url }), link = win.document.createElement('a'); link.href = win.URL.createObjectURL(new win.Blob([r.body], { type: 'text/csv' })); link.download = a.download; link.click(); win.setTimeout(() => win.URL.revokeObjectURL(link.href), 1e4);
  });
}
