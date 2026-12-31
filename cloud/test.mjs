// Runs the Cloudflare version on this machine, with no account: a new doctor's journey, a real restart, a two-year department, backup and reload.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
const cwd = import.meta.dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftledger-cloud-')), PORT = Number(process.env.PORT) || 3151, O = `http://127.0.0.1:${PORT}`, KEY = crypto.randomBytes(24).toString('hex');
let failed = 0; const need = (c, m) => { if (!c) failed++; console.log(c ? 'ok  ' : 'FAIL', m); }, nap = (n) => new Promise((r) => setTimeout(r, n));
const busy = () => new Promise((r) => { const s = net.connect(PORT, '127.0.0.1', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
async function start(name = 'main') {
  if (await busy()) throw new Error(`port ${PORT} is in use`);
  const p = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', PORT, '--ip', '127.0.0.1', '--inspector-port', PORT + 1000, '--persist-to', dir, '--var', `MAINTAIN_KEY:${KEY}`, '--var', 'METER:1', '--var', `DATABASE_NAME:${name}`], { cwd, detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  let log = ''; p.stdout.on('data', (x) => { log += x; }); p.stderr.on('data', (x) => { log += x; });
  for (let i = 0; i < 150; i++) { if ((await fetch(O + '/healthz').catch(() => 0)).ok) return { log: () => log, stop: async () => { try { process.kill(-p.pid, 'SIGTERM'); } catch {} for (let j = 0; j < 50 && await busy(); j++) await nap(100); if (await busy()) { process.kill(-p.pid, 'SIGKILL'); await nap(500); } if (await busy()) throw new Error('the simulator did not stop, so a restart would prove nothing'); } }; await nap(200); }
  throw new Error('did not start:\n' + log.slice(-1500));
}
const secret = (email, pw) => 'k1.' + crypto.pbkdf2Sync(pw, 'shiftledger:' + email, 600000, 32, 'sha256').toString('base64url'); // what public/lib.js sends
const client = (ck = '') => { const c = async (method, url, body) => { const t = performance.now(), r = await fetch(O + '/api' + url, { method, headers: { 'x-app': '1', cookie: ck, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }), s = r.headers.getSetCookie()[0]; if (s) ck = s.split(';')[0]; const x = await r.text(); let j; try { j = JSON.parse(x); } catch { j = x; } return { s: r.status, j, set: s, rows: Number(r.headers.get('x-rows')), ms: performance.now() - t }; }; c.cookie = () => ck; return c; };
const ops = (what, body, key = KEY) => fetch(`${O}/ops/${what}`, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key }, body });
const PW = 'sample-' + crypto.randomUUID(), mail = (n) => n.toLowerCase() + '@example.com';
let srv;
const other = process.env.PART === 'big' ? null : spawn(process.execPath, [import.meta.filename], { env: { ...process.env, PART: 'big', PORT: PORT + 1 }, stdio: ['ignore', 'pipe', 'inherit'] }); // both halves at once
let otherOut = ''; other?.stdout.on('data', (x) => { otherOut += x; }); const otherDone = other && new Promise((r) => other.on('exit', r));
try {
 if (other) {
  srv = await start(); const boss = client(), a = client(), stranger = client(), up = (c, n) => c('POST', '/signup', { name: 'Dr. ' + n, email: mail(n), phone: '+91 00000 00000', password: secret(mail(n), PW) });
  const page = await fetch(O + '/'); need(page.ok && /default-src 'self'/.test(page.headers.get('content-security-policy')) && (await page.text()).includes('app.js'), 'the site itself is served, with its security headers'); need((await fetch(O + '/wp-admin')).status === 404, 'other addresses are refused without waking the database');
  const s = await up(boss, 'Boss'); need(s.s === 200 && /HttpOnly; Secure; SameSite=Lax/.test(s.set), 'first doctor signs up, with a locked-down cookie'); await up(a, 'Asha'); await up(stranger, 'Stranger');
  need((await client()('POST', '/signup', { name: 'Dr. X', email: 'x@example.com', phone: '+91 00000 00000', password: 'a plain password' })).s === 400, 'an unprotected password is refused');
  need((await client()('POST', '/login', { email: mail('Asha'), password: secret(mail('Asha'), 'wrong-password') })).s === 401 && (await client()('POST', '/login', { email: mail('Asha'), password: secret(mail('Asha'), PW) })).s === 200, 'right password works, wrong one doesn’t');
  need((await boss('POST', '/institutions', { name: 'Test Department', tz: 'Asia/Kolkata', lead: 0, cancel: 0 })).s === 200, 'creates the department'); need((await a('GET', '/ledger')).s === 403, 'a new doctor sees nothing before approval');
  await a('POST', '/join', { id: (await a('GET', '/institutions?q=boss')).j[0].id }); const j = (await boss('GET', '/admin')).j.joins; need(j.length === 1 && j[0].email === mail('Asha'), 'the new doctor is in the database, waiting');
  const live = new AbortController(), feed = (await fetch(O + '/api/stream', { headers: { cookie: a.cookie() }, signal: live.signal })).body.getReader(); await feed.read(); const told = Promise.race([feed.read().then((x) => /event: sync/.test(new TextDecoder().decode(x.value))), nap(4000).then(() => false)]);
  await boss('POST', '/admin/joins/' + j[0].id, { yes: true }); need(await told, 'the waiting screen updates by itself on approval'); live.abort();
  need((await boss('GET', '/ledger')).j.people.some((p) => p.name === 'Dr. Asha') && (await a('GET', '/ledger')).j.people.some((p) => p.name === 'Dr. Boss'), 'approved: each is in the other’s duty account');
  const w = new Date(Date.now() + 19800e3), m = w.getUTCHours() * 60 + w.getUTCMinutes(), put = await boss('PUT', '/admin/slots', { slots: [{ kind: 'day', start: (m + 1) % 1440, end: (m + 2) % 1440 }] }); need(put.s === 200, 'changes the slots');
  const me = (await a('GET', '/me')).j, day = m === 1439 ? new Date(+w + 864e5).toISOString().slice(0, 10) : me.institution.today, d = (await a('POST', '/duties', { type: 'need', date: day, slotId: me.slots[0].id })).j.id; need(d > 0, 'posts a duty');
  const race = await Promise.all([boss('POST', `/duties/${d}/accept`, {}), boss('POST', `/duties/${d}/accept`, {})]); need(race.map((x) => x.s).sort().join() === '200,409', 'two accepts at once: one wins'); need((await a('POST', `/duties/${d}/approve`, {})).s === 200, 'approved');
  const link = (await boss('POST', `/admin/doctors/${j[0].id}/reset-link`, {})).j.token, again = 'fresh-' + PW; need((await client()('POST', '/reset', { token: link, email: mail('Boss'), password: secret(mail('Boss'), again) })).s === 400, 'a reset link needs the right email'); need((await a('POST', '/reset', { token: link, email: mail('Asha'), password: secret(mail('Asha'), again) })).s === 200, 'and then sets a new password');
  need((await a('PUT', '/profile', { name: 'Dr. Asha', phone: '+91 00000 00001', email: 'asha2@example.com', current: secret(mail('Asha'), again), next: secret('asha2@example.com', again) })).s === 200 && (await client()('POST', '/login', { email: 'asha2@example.com', password: secret('asha2@example.com', again) })).s === 200, 'changing the email keeps the password working');
  need((await ops('backup', null, 'x'.repeat(48))).status === 404 && (await fetch(O + '/ops/backup')).status === 404, 'maintenance is hidden without the key');
  const check = (commit) => new Promise((r) => spawn(process.execPath, ['check.mjs', O, commit], { cwd, stdio: 'ignore', env: { ...process.env, WAIT: '3', IDLE: '0' } }).on('exit', r)); need((await Promise.all([check(process.env.GITHUB_SHA || 'local'), check('another-commit')])).join() === '0,1', 'the deploy check accepts this version and refuses any other');
  await srv.stop(); need(!(await busy()), 'the server really stopped'); srv = await start();
  need((await a('GET', '/me')).j.me?.phone === '+91 00000 00001', 'after the restart: signed in, details kept');
  await nap(13e3); const woke = await a('GET', '/me'), saves = await a('PUT', '/admin/rules', {}); need(woke.s === 200 && woke.j.me?.name === 'Dr. Asha' && saves.s === 403 && (await boss('PUT', '/admin/rules', { lead: 0, cancel: 1 })).s === 200, 'after 13 quiet seconds the database wakes up, reads and saves'); let l; for (let i = 0; i < 80; i++) { l = (await a('GET', '/ledger')).j; if (l.check.count) break; await nap(2000); }
  need(l.check.ok && l.people.find((p) => p.name === 'Dr. Boss').minutes === -1 && (await boss('GET', '/ledger')).j.people.find((p) => p.name === 'Dr. Asha').minutes === 1, 'the finished duty is in both accounts, with no background job');
  const saved = await (await ops('backup')).json(); need(saved.tables.users.length === 3 && saved.tables.ledger.length === 1 && !saved.tables.sessions, 'backup holds everyone, and no sign-ins'); need((await ops('load', JSON.stringify(saved))).status === 409, 'a backup can’t overwrite live data'); const err = srv.log().match(/uncaught|exception|\[ERROR\]/gi); need(!err, 'no errors in the server log');
 } else {
  // Two years of a 40-doctor department, built with the real rules, then loaded into a second, empty database.
  Object.assign(process.env, { DB_PATH: ':memory:', CLOUD: '1' }); const A = await import('../server/app.js'), D = await import('../server/duties.js'), T = await import('../server/time.js'), B = await import('../server/db.js'), X = await import('../server/transfer.js'), who = (id) => B.get('SELECT * FROM users WHERE id=?', id), real = Date.now(), H = 3600e3;
  T.setNow(real - 730 * 24 * H); const ids = Array.from({ length: 40 }, (_, i) => i), pass = await A.hashPw(secret('d0@example.com', PW)); for (const i of ids) ids[i] = Number(B.run('INSERT INTO users(name,email,phone,pass,created_at) VALUES(?,?,?,?,?)', 'Dr. Number ' + i, `d${i}@example.com`, '+91 00000 00000', pass, T.now()).lastInsertRowid);
  A.createInstitution(who(ids[0]), { name: 'Big Department', tz: 'Asia/Kolkata' }); for (const i of ids.slice(1)) { A.join(who(i), 1); A.decideJoin(who(ids[0]), i, true); } const slots = B.all('SELECT id FROM slots ORDER BY id');
  for (let n = 0; n < 736; n++) { T.setNow(real - (730 - n) * 24 * H); D.tick(); const date = T.localDate(T.now() + 2 * 24 * H, 'Asia/Kolkata'); for (let k = 0; k < 4; k++) { const p = ids[(n * 4 + k * 7) % 40], q = ids[(n * 4 + k * 7 + 3) % 40], id = D.create(who(p), { type: k % 2 ? 'offer' : 'need', date, slotId: slots[k].id }).id; if (n < 730 || k < 2) { D.accept(who(q), id); D.approve(who(p), id); } } }
  T.setNow(real); srv = await start('big'); const t0 = performance.now(), got = await (await ops('load', JSON.stringify(X.exportAll()))).json(); need(got.ledger > 2800, `two years loaded in ${Math.round(performance.now() - t0)} ms: ${got.duties} duties, ${got.ledger} records`);
  const c = client(); await c('POST', '/login', { email: 'd0@example.com', password: secret('d0@example.com', PW) }); const today = T.localDate(real, 'Asia/Kolkata'), later = T.localDate(real + 34 * 24 * H, 'Asia/Kolkata'); let open = 0;
  for (const u of ['/me', `/calendar?from=${today}&to=${later}`, '/mine', '/ledger', '/admin', '/admin/metrics?days=30']) { const t = []; let r; for (let i = 0; i < 5; i++) { r = await c('GET', u); t.push(r.ms); } t.sort((x, y) => x - y); if (['/me', '/calendar', '/mine', '/ledger'].some((x) => u.startsWith(x))) open += r.rows; console.log(`     ${u.split('?')[0].padEnd(16)} ${String(r.rows).padStart(6)} rows read, ${t[2].toFixed(1)} ms`); }
  need(open < 5000, `opening all four main pages reads ${open} rows, so the free 5,000,000 a day covers about ${Math.floor(5e6 / open)} such visits`); need((await c('GET', '/ledger')).j.check.ok, 'the big account checks out');
  const err = srv.log().match(/uncaught|exception|\[ERROR\]/gi); need(!err, 'no errors in the server log, big department');
 }
} catch (e) { failed++; console.log('FAIL', e.stack.split('\n').slice(0, 3).join(' ')); }
await srv?.stop().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); if (other) { if (await otherDone) failed++; process.stdout.write(otherOut); }
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
