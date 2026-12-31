// Shared by the test files. Import it only after setting process.env, because the server reads its settings on import.
export const { db, get, all, run } = await import('../server/db.js');
import { createHash } from 'node:crypto';
export const T = await import('../server/time.js'), D = await import('../server/duties.js'), A = await import('../server/app.js'), N = await import('../server/notify.js');
export const { HOUR, DAY } = T, MIN = 60e3, TZ = 'Asia/Kolkata', at = (date, h) => T.toUtc(date, h * 60, TZ);
export const PW = 'sample-' + crypto.randomUUID(), HASH = await A.hashPw(PW);
let n = 0;
export const who = (id) => get('SELECT * FROM users WHERE id=?', id);
export const mk = () => Number(run('INSERT INTO users(name,email,phone,pass,created_at) VALUES(?,?,?,?,?)', 'Dr ' + ++n, `u${n}@x.test`, '+91 1234567', HASH, T.now()).lastInsertRowid);
export function dept(size = 4) {
  const ids = Array.from({ length: size }, mk); A.createInstitution(who(ids[0]), { name: 'Dept ' + n, tz: TZ }); const inst = who(ids[0]).institution_id;
  for (const u of ids.slice(1)) { A.join(who(u), inst); A.decideJoin(who(ids[0]), u, true); }
  const slots = all('SELECT * FROM slots WHERE institution_id=? ORDER BY id', inst);
  return { ids, inst, slots, post: (by, type, date, s) => D.create(who(by), { type, date, slotId: slots[s].id }).id };
}
const srv = A.app.listen(0); await new Promise((r) => srv.once('listening', r)); srv.unref();
/** A signed-in cookie without the slow password check. */
export function session(id) { const t = crypto.randomUUID(); run('INSERT INTO sessions VALUES(?,?,?)', createHash('sha256').update(t).digest('hex'), id, Date.now() + 1e6); return 'sid=' + t; }
/** A small browser: keeps its own cookie. */
export function client(cookie = '') {
  const call = async (method, url, body, head = { 'x-app': '1' }) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api${url}`, { method, headers: { ...head, cookie, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, text, set };
  };
  return { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), async login(id, pw = PW) { return call('POST', '/login', { email: who(id).email, password: pw }); } };
}
