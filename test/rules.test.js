import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, { DB_PATH: ':memory:', ALERTS: 'on' });
const { db, get, all, run } = await import('../server/db.js'), T = await import('../server/time.js');
const D = await import('../server/duties.js'), A = await import('../server/app.js'), N = await import('../server/notify.js');
const { HOUR, DAY } = T, TZ = 'Asia/Kolkata', at = (date, h) => T.toUtc(date, h * 60, TZ);
let n = 0;
const who = (id) => get('SELECT * FROM users WHERE id=?', id);
const mk = () => Number(run('INSERT INTO users(name,email,phone,pass,created_at) VALUES(?,?,?,?,?)', 'Dr ' + ++n, `u${n}@x.test`, '1234567', 'x', T.now()).lastInsertRowid);
function dept(size = 4) {
  T.setNow(at('2027-01-04', 9)); const ids = Array.from({ length: size }, mk);
  A.createInstitution(who(ids[0]), { name: 'Dept ' + n, tz: TZ }); const inst = who(ids[0]).institution_id;
  for (const u of ids.slice(1)) { A.join(who(u), inst); A.decideJoin(who(ids[0]), u, true); }
  const slots = all('SELECT * FROM slots WHERE institution_id=? ORDER BY id', inst);
  return { ids, inst, slots, post: (by, type = 'need', date = '2027-01-08', s = 0) => D.create(who(by), { type, date, slotId: slots[s].id }).id };
}
const status = (id) => get('SELECT status FROM duties WHERE id=?', id).status;
const types = (u) => all('SELECT type FROM notifications WHERE user_id=? ORDER BY id', u).map((x) => x.type);
const go = (d, id, by, acc) => { D.accept(who(acc), id); D.approve(who(by), id); };
const fails = (fn, re) => assert.throws(fn, (e) => re.test(e.message));

test('need: acceptor works, creator owes; offer is the other way round', () => {
  const d = dept(), [, a, b] = d.ids, x = d.post(a), y = d.post(a, 'offer', '2027-01-09', 4);
  go(d, x, a, b); go(d, y, a, b); assert.equal(status(x), 'pending');
  T.setNow(at('2027-01-08', 10)); D.tick(); assert.equal(status(x), 'pending', 'not completed before the end time');
  assert.equal(all('SELECT * FROM ledger WHERE institution_id=?', d.inst).length, 0);
  T.setNow(at('2027-01-10', 3)); D.tick(); D.tick();
  const mine = D.ledgerFor(who(a)).find((p) => p.id === b), theirs = D.ledgerFor(who(b)).find((p) => p.id === a);
  assert.deepEqual([mine.day, mine.night, mine.minutes], [-1, 1, 180]); assert.deepEqual([theirs.day, theirs.night, theirs.minutes], [1, -1, -180]);
  assert.equal(mine.entries.length, 2); assert.equal(D.verify(d.inst).ok, true);
  assert.equal(types(a).filter((t) => t === 'completed').length, 2); assert.equal(types(b).filter((t) => t === 'completed').length, 2);
});
test('reminders: only the working doctor, 1 day and 1 hour before', () => {
  const d = dept(), [, a, b] = d.ids; go(d, d.post(a), a, b); go(d, d.post(a, 'offer', '2027-01-09', 0), a, b);
  const seen = (u) => types(u).filter((t) => t.startsWith('reminder'));
  T.setNow(at('2027-01-07', 7.9)); D.tick(); assert.deepEqual(seen(b), []);
  T.setNow(at('2027-01-07', 8)); D.tick(); D.tick(); assert.deepEqual(seen(b), ['reminder_day']); assert.deepEqual(seen(a), []);
  T.setNow(at('2027-01-08', 7)); D.tick(); assert.deepEqual(seen(b), ['reminder_day', 'reminder_hour']);
  T.setNow(at('2027-01-09', 7)); D.tick(); assert.equal(seen(b).length, 2); assert.ok(seen(a).includes('reminder_hour'));
});
test('reminders: short notice skips the 1-day one; cancelling deletes them; missed ones are not sent late', () => {
  const d = dept(), [, a, b] = d.ids, x = d.post(a, 'need', '2027-01-05', 0); go(d, x, a, b);
  assert.deepEqual(all('SELECT kind FROM reminders WHERE duty_id=?', x).map((r) => r.kind), ['hour']);
  D.cancel(who(b), x); assert.equal(all('SELECT * FROM reminders WHERE duty_id=?', x).length, 0); assert.ok(types(a).includes('cancelled'));
  const y = d.post(a, 'need', '2027-01-09', 0); go(d, y, a, b); T.setNow(at('2027-01-09', 9)); D.tick(); assert.ok(!types(b).some((t) => t.startsWith('reminder')));
});
test('cancel: allowed up to the cutoff, locked after; admin and outsiders never', () => {
  const d = dept(), [admin, a, b, c] = d.ids, x = d.post(a), y = d.post(a, 'need', '2027-01-09'); go(d, x, a, b); go(d, y, a, b);
  fails(() => D.cancel(who(admin), x), /Only the doctors/); fails(() => D.cancel(who(c), x), /Only the doctors/);
  T.setNow(at('2027-01-08', 4) + 1000); fails(() => D.cancel(who(a), x), /Too late/);
  assert.throws(() => run("UPDATE duties SET status='cancelled', updated_at=? WHERE id=?", T.now(), x), /not allowed/);
  T.setNow(at('2027-01-09', 4)); D.cancel(who(b), y); assert.equal(status(y), 'cancelled');
  T.setNow(at('2027-01-10', 0)); D.tick(); assert.equal(all('SELECT * FROM ledger WHERE duty_id=?', y).length, 0);
});
test('admin rule changes only affect future postings', () => {
  const d = dept(), [, a, b] = d.ids, x = d.post(a); go(d, x, a, b);
  run('UPDATE institutions SET cancel_min=6000 WHERE id=?', d.inst); T.setNow(at('2027-01-08', 3)); D.cancel(who(a), x); assert.equal(status(x), 'cancelled');
});
test('accept: one winner, no self-accept, no overlaps, own open posting must be replaced', () => {
  const d = dept(5), [, a, b, c, e] = d.ids, x = d.post(a);
  fails(() => D.accept(who(a), x), /your own/); D.accept(who(b), x); fails(() => D.accept(who(c), x), /just accepted/);
  const y = d.post(c); fails(() => D.accept(who(b), y), /already have a duty/); fails(() => d.post(a), /already have a duty/);
  const o = d.post(e, 'offer'); assert.throws(() => D.accept(who(c), o), (z) => z.code === 'own_open'); D.accept(who(c), o, true); assert.equal(status(y), 'cancelled'); assert.equal(status(o), 'awaiting');
});
test('decline and withdraw reopen the slot and tell the other doctor', () => {
  const d = dept(), [, a, b] = d.ids, x = d.post(a); D.accept(who(b), x); fails(() => D.approve(who(b), x), /Only the doctor who posted/);
  D.decline(who(a), x); assert.equal(status(x), 'open'); assert.ok(types(b).includes('declined'));
  D.accept(who(b), x); D.withdraw(who(b), x); assert.equal(status(x), 'open'); assert.ok(types(a).includes('withdrawn'));
});
test('unconfirmed duties expire at the start time and never reach the ledger', () => {
  const d = dept(), [, a, b, c] = d.ids, x = d.post(a), y = d.post(c); D.accept(who(b), x); T.setNow(at('2027-01-08', 8));
  fails(() => D.approve(who(a), x), /already started/); D.tick(); assert.deepEqual([status(x), status(y)], ['expired', 'expired']); assert.ok(types(a).includes('expired') && types(b).includes('expired') && types(c).includes('expired'));
  T.setNow(at('2027-01-09', 8)); D.tick(); assert.equal(D.verify(d.inst).count, 0);
});
test('posting respects lead time; the 2 AM slot belongs to the date it starts on', () => {
  const d = dept(), [, a] = d.ids; T.setNow(at('2027-01-04', 9.01)); fails(() => d.post(a, 'need', '2027-01-04', 1), /Too late to post/); d.post(a, 'need', '2027-01-04', 2);
  const x = get('SELECT * FROM duties WHERE id=?', d.post(a, 'need', '2027-01-09', 5)), y = get('SELECT * FROM duties WHERE id=?', d.post(a, 'need', '2027-01-09', 4));
  assert.equal(x.start_at, at('2027-01-09', 2)); assert.equal(y.end_at, at('2027-01-10', 2)); fails(() => d.post(a, 'need', '2027-02-30'), /Pick a date/);
});
test('the database itself refuses edits, and tampering is detected', () => {
  const d = dept(), [, a, b, c] = d.ids, x = d.post(a), y = d.post(a, 'need', '2027-01-09'); go(d, x, a, b); go(d, y, a, b);
  for (const [col, v] of [['acceptor_id', c], ['minutes', 1], ['creator_id', c], ['start_at', 5]]) assert.throws(() => run(`UPDATE duties SET ${col}=?, status='cancelled', updated_at=? WHERE id=?`, v, T.now(), x), /locked/, col); assert.throws(() => run('DELETE FROM duties WHERE id=?', x), /cannot be deleted/);
  T.setNow(at('2027-01-10', 9)); D.tick();
  assert.throws(() => run('UPDATE ledger SET minutes=1'), /permanent/); assert.throws(() => run('DELETE FROM ledger'), /permanent/); assert.throws(() => run("UPDATE duties SET status='open' WHERE id=?", x), /not allowed/);
  db.exec('DROP TRIGGER ledger_no_update'); const e = get('SELECT * FROM ledger WHERE duty_id=?', x); db.prepare('UPDATE ledger SET minutes=999 WHERE seq=?').run(e.seq); assert.deepEqual([D.verify(d.inst).ok, D.verify(d.inst).brokenAt], [false, e.seq]);
});
test('a reversal needs the other doctor, keeps the original and nets to zero', () => {
  const d = dept(), [admin, a, b, c] = d.ids, x = d.post(a); go(d, x, a, b); T.setNow(at('2027-01-08', 12)); D.tick(); const { seq } = get('SELECT * FROM ledger WHERE duty_id=?', x);
  fails(() => D.askReversal(who(c), seq, 'no'), /can’t be reversed/); fails(() => D.askReversal(who(a), seq, ' '), /what went wrong/); D.askReversal(who(a), seq, 'Did not arrive'); fails(() => D.askReversal(who(b), seq, 'x'), /already waiting/);
  const r = get('SELECT * FROM reversals WHERE seq=?', seq); for (const u of [a, admin, c]) fails(() => D.answerReversal(who(u), r.id, true), /nothing to answer/);
  D.answerReversal(who(b), r.id, true); const p = D.ledgerFor(who(a)).find((q) => q.id === b); assert.deepEqual([p.day, p.minutes, p.entries.length], [0, 0, 2]); assert.equal(D.verify(d.inst).ok, true); fails(() => D.askReversal(who(a), seq, 'again'), /already reversed/);
});
test('the demo clock stops at every due time, so reminders read exactly right', () => {
  const d = dept(), [, a, b] = d.ids; T.setNow(at('2027-01-04', 9) + 8 * 60e3); go(d, d.post(a), a, b);
  const end = at('2027-01-08', 12); for (let t = T.now(); t < end;) { t = Math.min(end, D.nextDue(t) ?? end); T.setNow(t); D.tick(); }
  const seen = all("SELECT title FROM notifications WHERE user_id=? AND type LIKE 'reminder%' ORDER BY id", b).map((x) => x.title);
  assert.deepEqual(seen, ['Your duty starts in 1 day', 'Your duty starts in 1 hour']); assert.equal(D.verify(d.inst).count, 1);
});
test('alerts: important ones cannot be muted, broadcasts can', () => {
  const d = dept(), [, a, b] = d.ids, p = N.prefsOf(who(b)), none = { app: 0, push: 0, email: 0 };
  assert.throws(() => N.savePrefs(b, { ...p, reminder_hour: none }), /at least one/); N.savePrefs(b, { ...p, broadcast: none, action: { app: 0, push: 1, email: 0 } });
  const before = types(b).length, x = d.post(a); assert.equal(types(b).length, before); D.accept(who(b), x); D.approve(who(a), x);
  assert.equal(get('SELECT in_app FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 1', b).in_app, 1, 'push chosen but no device: falls back to in-app');
});
test('web: strangers, forged requests, other departments and non-admins are blocked', async () => {
  const srv = A.app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (method, url, body, cookie, head = { 'x-app': '1' }) => { const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...head, ...(cookie && { cookie }) }, body: body && JSON.stringify(body) }); return { s: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], j: await r.json().catch(() => null) }; };
  const u = (k) => ({ name: 'Dr Web ' + k, email: `web${k}@x.test`, phone: '+91 12345 67890', password: 'correct horse ' + k });
  T.setNow(at('2027-01-04', 9)); const a = (await call('POST', '/signup', u(1))).cookie, b = (await call('POST', '/signup', u(2))).cookie, c = (await call('POST', '/signup', u(3))).cookie;
  assert.equal((await call('POST', '/signup', u(1))).s, 409); assert.equal((await call('GET', '/mine')).s, 401); assert.equal((await call('POST', '/logout', {}, a, {})).s, 403);
  await call('POST', '/institutions', { name: 'Web dept', tz: TZ }, a); await call('POST', '/institutions', { name: 'Other dept', tz: TZ }, c);
  const found = (await call('GET', '/institutions?q=web%201', null, b)).j; assert.equal(found[0].name, 'Web dept'); await call('POST', '/join', { id: found[0].id }, b);
  assert.equal((await call('GET', '/calendar?from=2027-01-01&to=2027-02-01', null, b)).s, 403); assert.equal((await call('GET', '/admin', null, b)).s, 403);
  const j = (await call('GET', '/admin', null, a)).j.joins[0]; await call('POST', `/admin/joins/${j.id}`, { yes: true }, a); assert.equal((await call('GET', '/admin', null, b)).s, 403);
  const slot = (await call('GET', '/me', null, a)).j.slots[0].id, x = (await call('POST', '/duties', { type: 'need', date: '2027-01-08', slotId: slot }, b)).j;
  assert.equal((await call('POST', `/duties/${x.id}/accept`, {}, c)).s, 404); assert.equal((await call('POST', `/duties/${x.id}/cancel`, {}, a)).s, 403);
  const race = await Promise.all([call('POST', `/duties/${x.id}/accept`, {}, a), call('POST', `/duties/${x.id}/accept`, {}, a)]); assert.deepEqual(race.map((r) => r.s).sort(), [200, 409]);
  assert.equal((await call('POST', '/login', { email: 'web1@x.test', password: 'wrong' })).s, 401); assert.equal((await call('POST', '/login', { email: 'WEB1@x.test', password: u(1).password })).s, 200); assert.equal((await call('POST', '/demo/as', { id: 1 })).s, 404);
  srv.closeAllConnections(); srv.close();
});
