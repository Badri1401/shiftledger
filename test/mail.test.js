import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
// A tiny mail server on this machine. It can be told to fail, like a real one sometimes does.
const inbox = []; let failNext = 0;
const smtp = net.createServer((s) => {
  let to = '', data = null, buf = ''; s.write('220 test\r\n'); s.on('error', () => {});
  s.on('data', (chunk) => { buf += chunk; for (let i; (i = buf.indexOf('\r\n')) >= 0;) { const l = buf.slice(0, i); buf = buf.slice(i + 2);
    if (data !== null) { if (l === '.') { inbox.push({ to, text: data.replace(/=\r\n/g, '').replace(/((?:=[0-9A-F]{2})+)/g, (m) => Buffer.from(m.replace(/=/g, ''), 'hex').toString()) }); data = null; s.write('250 ok\r\n'); } else data += l + '\r\n'; continue; }
    if (/^RCPT/i.test(l)) { if (failNext > 0) { failNext--; s.write('451 try later\r\n'); } else { to = /<(.+)>/.exec(l)[1]; s.write('250 ok\r\n'); } } else if (/^DATA/i.test(l)) { data = ''; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n'); else s.write('250 ok\r\n'); } });
});
await new Promise((r) => smtp.listen(0, '127.0.0.1', r)); smtp.unref();
Object.assign(process.env, { ALERTS: 'on', DB_PATH: ':memory:', SMTP_URL: `smtp://127.0.0.1:${smtp.address().port}?ignoreTLS=true`, MAIL_FROM: 'ShiftLedger <duty@example.com>', APP_URL: 'http://localhost:3000' });
const { D, N, T, get, all, who, dept, client, at, MIN, PW } = await import('./helpers.js');
const until = async (f) => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('timed out'); };

test('alerts and reminders arrive by email, with a link', async () => {
  T.setNow(at('2027-03-01', 9)); const d = dept(3), [, a, b] = d.ids, id = d.post(a, 'need', '2027-03-05', 0); D.accept(who(b), id); D.approve(who(a), id); await N.deliver();
  assert.ok(inbox.some((m) => m.to === who(a).email && /accepted your Need duty/.test(m.text))); assert.ok(inbox.some((m) => m.to === who(b).email && /Duty confirmed/.test(m.text) && m.text.includes('http://localhost:3000/#/mine')));
  inbox.length = 0; T.setNow(at('2027-03-04', 8)); D.tick(); T.setNow(at('2027-03-05', 7)); D.tick(); await N.deliver();
  assert.deepEqual(inbox.map((m) => [m.to, /starts in 1 (day|hour)/.exec(m.text)?.[1]]), [[who(b).email, 'hour']], 'the day-before reminder is stale by now, and only the working doctor is told');
});
test('after a server outage, the late reminder still goes out and says the true time left', async () => {
  T.setNow(at('2027-03-11', 9)); const d = dept(3), [, a, b] = d.ids, id = d.post(a, 'need', '2027-03-15', 0); D.accept(who(b), id); D.approve(who(a), id); await N.deliver(); inbox.length = 0;
  T.setNow(at('2027-03-14', 22)); D.tick(); await N.deliver(); assert.equal(inbox.length, 1); assert.match(inbox[0].text, /starts in 10 hours/); assert.equal(inbox[0].to, who(b).email);
});
test('a failed email is tried again, then delivered once', async () => {
  T.setNow(at('2027-04-01', 9)); const d = dept(3), [, a, b] = d.ids; await N.deliver(); inbox.length = 0; failNext = 1; const id = d.post(a, 'need', '2027-04-05', 0); D.accept(who(b), id); await N.deliver();
  assert.equal(inbox.length, 0); assert.equal(get("SELECT COUNT(*) c FROM deliveries WHERE status='queued' AND attempts=1").c, 1); await N.deliver(); assert.equal(inbox.length, 0, 'waits before trying again');
  T.setNow(T.now() + 2 * MIN); await N.deliver(); await N.deliver(); assert.equal(inbox.length, 1); assert.equal(get("SELECT COUNT(*) c FROM deliveries WHERE status='queued'").c, 0);
});
test('password reset: works once, expires, tells strangers nothing', async () => {
  const d = dept(2), u = d.ids[1], old = client(); await old.login(u); inbox.length = 0;
  const yes = await client().post('/forgot', { email: who(u).email.toUpperCase() }), no = await client().post('/forgot', { email: 'nobody@x.test' }); assert.deepEqual([yes.status, yes.text], [no.status, no.text]);
  await until(() => inbox.length); assert.equal(inbox.length, 1); assert.equal(inbox[0].to, who(u).email); const token = /#\/reset\?token=([\w-]+)/.exec(inbox[0].text)[1];
  assert.equal(get('SELECT COUNT(*) c FROM resets WHERE token=?', token).c, 0, 'the link itself is never stored'); const next = 'reset-' + crypto.randomUUID();
  assert.equal((await client().post('/reset', { token, password: 'short' })).status, 400); assert.equal((await client().post('/reset', { token: 'wrong', password: next })).status, 400);
  const c = client(); assert.equal((await c.post('/reset', { token, password: next })).status, 200); assert.equal((await c.get('/mine')).status, 200, 'signed in'); assert.equal((await old.get('/mine')).status, 401, 'old devices are out');
  assert.equal((await client().post('/reset', { token, password: next })).status, 400, 'one use only'); assert.equal((await client().login(u)).status, 401); assert.equal((await client().login(u, next)).status, 200);
  await client().post('/forgot', { email: who(u).email }); await until(() => inbox.length === 2); const t2 = /token=([\w-]+)/.exec(inbox[1].text)[1]; const { run } = await import('../server/db.js'); run('UPDATE resets SET expires_at=?', Date.now() - 1); assert.equal((await client().post('/reset', { token: t2, password: next })).status, 400, 'expired');
});
