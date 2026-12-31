// The part of Express that server/app.js uses, answering calls inside the page instead of over a network.
class Router {
  stack = [];
  use(...a) { const path = typeof a[0] === 'string' ? a.shift() : ''; for (const h of a.flat(9)) this.stack.push({ path, h }); return this; }
  #add(method, path, hs) { const keys = []; this.stack.push({ method, hs: hs.flat(9), keys, re: new RegExp('^' + path.replace(/\./g, '\\.').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$') }); return this; }
  get(p, ...h) { return this.#add('GET', p, h); } post(p, ...h) { return this.#add('POST', p, h); } put(p, ...h) { return this.#add('PUT', p, h); }
  async handle(req, res, path) {
    for (const l of this.stack) {
      const m = l.method && l.method === req.method && l.re.exec(path); if (l.method ? !m : !path.startsWith(l.path)) continue;
      if (l.h instanceof Router) { if (await l.h.handle(req, res, path.slice(l.path.length) || '/')) return true; continue; }
      if (l.h?.length === 4) continue; // error handler
      if (m) req.params = Object.fromEntries(l.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      let on = true; for (const h of l.hs || [l.h]) { on = false; await h(req, res, () => { on = true; }); if (!on) return true; }
    }
    return false;
  }
}
class App extends Router {
  disable() {} set() {} listen() {}
  jar = new Map(); // one cookie jar for the whole demo
  /** Answers one request. A stream keeps calling onData until close() is called. */
  async request({ method = 'GET', url, headers = {}, body = '', onData }) {
    const u = new URL(url, 'http://demo'), h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), shut = []; h.cookie = [...this.jar].map((c) => c.join('=')).join('; ');
    const req = { method, headers: h, ip: 'demo', query: Object.fromEntries(u.searchParams), get: (k) => h[k.toLowerCase()], on: (e, f) => shut.push(f), raw: body };
    const out = { status: 200, headers: {}, body: '', close: () => shut.forEach((f) => f()) };
    const res = { headersSent: false, set: (k, v) => { Object.assign(out.headers, typeof k === 'object' ? k : { [k]: v }); return res; }, status: (n) => { out.status = n; return res; }, type: (t) => res.set('Content-Type', t), attachment: () => res, send: (x) => { out.body = x; res.headersSent = true; }, json: (x) => { res.set('Content-Type', 'application/json'); res.send(JSON.stringify(x)); },
      cookie: (k, v) => { this.jar.set(k, v); }, clearCookie: (k) => { this.jar.delete(k); }, writeHead: () => {}, write: (x) => onData?.(x), sendFile: () => {} };
    try { await this.handle(req, res, u.pathname); } catch (e) { this.stack.find((l) => l.h?.length === 4).h(e, req, res, () => {}); }
    return out;
  }
}
const express = () => new App();
Object.assign(express, { Router: () => new Router(), json: () => (req, res, next) => { if (req.raw) req.body = JSON.parse(req.raw); next(); }, static: () => (req, res, next) => next() });
export default express;
