// The real app on Cloudflare. One Durable Object holds the whole database and runs the same server/ files, so two doctors can never act at the same instant.
import { DurableObject } from 'cloudflare:workers';
import crypto from 'node:crypto';

let S; // the server modules, loaded once the database is at hand
const sha = (s) => crypto.createHash('sha256').update(s).digest();
const cookie = ([k, v, o = {}]) => `${k}=${v}; Path=${o.path || '/'}; Max-Age=${Math.floor((o.maxAge || 0) / 1000)}; HttpOnly; Secure; SameSite=Lax`;

export class Department extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); globalThis.__shiftledger = ctx; process.env.CLOUD = '1';
    ctx.blockConcurrencyWhile(async () => { S = { ...(await import('../server/app.js')), ...(await import('../server/duties.js')), ...(await import('../server/transfer.js')), ...(await import('../server/db.js')), ...(await import('../server/notify.js')) }; S.forgetStreams(); }); // this runs again each time the database wakes, but the modules stay loaded
  }
  async fetch(req) {
    const u = new URL(req.url), sql = this.ctx.storage.sql, body = req.method === 'GET' ? '' : await req.text(); globalThis.__rows = 0;
    S.tick(); // no background job: finished and expired duties are settled whenever anyone opens the app
    if (u.pathname.startsWith('/ops/')) return this.ops(req, u.pathname.slice(5), body);
    let feed, early = ''; const r = await S.app.request({ method: req.method, url: u.pathname + u.search, headers: Object.fromEntries(req.headers), body, onData: (t) => { if (feed) try { feed.enqueue(new TextEncoder().encode(t)); } catch {} else early += t; } });
    const h = new Headers(r.headers); for (const c of r.cookies) h.append('Set-Cookie', cookie(c)); if (this.env.METER) h.set('x-rows', globalThis.__rows);
    if (u.pathname === '/healthz') h.set('x-build', BUILD); // which commit is running, so a deploy can be confirmed
    if (!r.stream) return new Response(r.body, { status: r.status, headers: h });
    return new Response(new ReadableStream({ start(c) { feed = c; c.enqueue(new TextEncoder().encode(early)); }, cancel() { r.close(); } }), { status: r.status, headers: h });
  }
  /** For whoever maintains the site, with the MAINTAIN_KEY secret: see cloud/ops.mjs. */
  ops(req, what, body) {
    const key = this.env.MAINTAIN_KEY || '', given = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (key.length < 32 || !crypto.timingSafeEqual(sha(key), sha(given))) return new Response('Not found', { status: 404 });
    try {
      if (what === 'backup' && req.method === 'GET') return Response.json(S.exportAll());
      if (what === 'load' && req.method === 'POST') return Response.json(S.importAll(JSON.parse(body)));
      if (what === 'reset-link' && req.method === 'POST') { const x = S.get('SELECT id FROM users WHERE email=?', JSON.parse(body).email); return x ? Response.json({ token: S.resetLink(x.id, 864e5) }) : Response.json({ error: 'No account has that email.' }, { status: 404 }); }
    } catch (e) { return Response.json({ error: e.message }, { status: e.status || 500 }); }
    return new Response('Not found', { status: 404 });
  }
}
export default {
  fetch(req, env) {
    const p = new URL(req.url).pathname; // pages and pictures never reach this point: Cloudflare serves them directly
    if (!p.startsWith('/api/') && !p.startsWith('/ops/') && p !== '/healthz') return new Response('Not found', { status: 404 });
    return env.DEPARTMENT.get(env.DEPARTMENT.idFromName(env.DATABASE_NAME || 'main'), { locationHint: 'apac' }).fetch(req);
  },
};
