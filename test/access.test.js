import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
const { A, D, T, get, all, run, who, mk, dept, client, session, at, PW } = await import('./helpers.js');

// Every route must be listed here with the least access it needs. A new route fails this file until someone decides.
const LEVEL = { visitor: 0, user: 1, doctor: 2, admin: 3 };
const ROUTES = {
  'POST /signup': 'visitor', 'POST /login': 'visitor', 'POST /forgot': 'visitor', 'POST /reset': 'visitor', 'GET /me': 'visitor',
  'POST /password': 'user', 'POST /logout': 'user', 'PUT /profile': 'user', 'PUT /prefs': 'user', 'GET /institutions': 'user', 'POST /institutions': 'user', 'POST /join': 'user', 'POST /join/withdraw': 'user',
  'GET /notifications': 'user', 'POST /notifications/read': 'user', 'POST /push': 'user', 'POST /push/remove': 'user', 'GET /stream': 'user',
  'GET /calendar': 'doctor', 'GET /mine': 'doctor', 'GET /duties/:id': 'doctor', 'POST /duties': 'doctor', 'POST /duties/:id/accept': 'doctor', 'POST /duties/:id/approve': 'doctor', 'POST /duties/:id/decline': 'doctor', 'POST /duties/:id/withdraw': 'doctor', 'POST /duties/:id/cancel': 'doctor',
  'GET /ledger': 'doctor', 'GET /ledger.csv': 'doctor', 'POST /ledger/:seq/reversal': 'doctor', 'POST /reversals/:id': 'doctor',
  'GET /admin': 'admin', 'GET /admin/metrics': 'admin', 'GET /admin/duties.csv': 'admin', 'GET /admin/doctors.csv': 'admin', 'POST /admin/joins/:id': 'admin', 'PUT /admin/rules': 'admin', 'PUT /admin/slots': 'admin',
  'POST /admin/doctors/:id/make-admin': 'admin', 'POST /admin/doctors/:id/remove': 'admin', 'POST /admin/doctors/:id/restore': 'admin', 'POST /admin/doctors/:id/reset-link': 'admin',
};
const real = A.api.stack.filter((l) => l.route).flatMap((l) => Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${l.route.path}`));

test('every route has a decided access level, and the demo routes are absent', () => {
  assert.deepEqual([...real].sort(), Object.keys(ROUTES).sort());
});
test('each layer reaches only its own routes', async () => {
  const d = dept(2), waiting = mk(); A.join(who(waiting), d.inst);
  const people = [['visitor', null, 0], ['pending', waiting, 1], ['doctor', d.ids[1], 2], ['admin', d.ids[0], 3]]; let checked = 0;
  for (const [route, need] of Object.entries(ROUTES)) for (const [name, id, level] of people) {
    if (route === 'GET /stream' && level >= 1) continue; // stays open by design; covered by the browser tests
    const c = client(id ? session(id) : ''), [m, path] = route.split(' '), r = await c.call(m, path.replace(/:\w+/, '999999'), m === 'GET' ? undefined : {});
    const blocked = r.status === 401 || r.status === 403, should = level < LEVEL[need];
    if (route === 'POST /login') assert.equal(r.status, 401); else assert.equal(blocked, should, `${name} on ${route} got ${r.status}`);
    if (should) assert.equal(r.status, level ? 403 : 401, `${name} on ${route}`);
    assert.ok(r.status < 500 || route === 'POST /forgot', `${name} on ${route} crashed with ${r.status}`); checked++;
  }
  assert.ok(checked > 150, `only ${checked} checks ran`);
});
test('the admin has no route that changes a duty or the ledger', () => {
  const writes = Object.keys(ROUTES).filter((r) => r.includes('/admin') && !r.startsWith('GET')); assert.equal(writes.length, 7);
  assert.ok(writes.every((r) => /joins|rules|slots|doctors/.test(r)), writes.join());
});
test('one institution can’t see or touch another', async () => {
  T.setNow(at('2027-02-01', 9)); const a = dept(3), b = dept(3), duty = a.post(a.ids[1], 'need', '2027-02-05', 0), c = client(); assert.equal((await c.login(b.ids[0])).status, 200);
  assert.equal((await c.get('/duties/' + duty)).status, 404); assert.equal((await c.post(`/duties/${duty}/accept`)).status, 404);
  assert.deepEqual((await c.get('/calendar?from=2027-02-01&to=2027-02-28')).json, []);
  for (const x of ['remove', 'make-admin', 'restore']) assert.equal((await c.post(`/admin/doctors/${a.ids[1]}/${x}`)).status, 404);
  assert.equal((await c.get('/admin')).json.doctors.length, 3); assert.equal((await c.get('/admin/metrics?days=0')).json.needCover.length, 0);
  assert.ok(!(await c.get('/admin/duties.csv')).text.includes('2027-02-05'));
});
test("the calendar shows a confirmed duty only to the two doctors in it", async () => {
  T.setNow(at("2027-02-01", 9)); const d = dept(4), [boss, a, b, x] = d.ids, id = d.post(a, "need", "2027-02-01", 4), sees = async (u) => { const c = client(); await c.login(u); return (await c.get("/calendar?from=2027-02-01&to=2027-02-01")).json.map((q) => q.id).includes(id); }, who4 = async () => [await sees(a), await sees(b), await sees(x), await sees(boss)];
  assert.deepEqual(await who4(), [true, true, true, true], "open: everyone"); D.accept(who(b), id); assert.deepEqual(await who4(), [true, true, true, true], "in review: everyone"); D.approve(who(a), id); assert.deepEqual(await who4(), [true, true, false, false], "confirmed: only the two");
  T.setNow(at("2027-02-01", 23)); D.tick(); assert.deepEqual(await who4(), [true, true, false, false], "still there during the shift"); T.setNow(at("2027-02-02", 2.1)); D.tick(); assert.deepEqual(await who4(), [false, false, false, false], "gone once completed");
});
test('a request without the app header is refused', async () => {
  const d = dept(2), c = client(); await c.login(d.ids[1]); const r = await c.call('POST', '/logout', {}, {}); assert.equal(r.status, 403); assert.equal((await c.get('/mine')).status, 200);
});
test('contact numbers and emails reach only the people who need them', async () => {
  T.setNow(at('2027-02-01', 9)); const d = dept(4), [, a, b, x] = d.ids, id = d.post(a, 'need', '2027-02-05', 0); D.accept(who(b), id);
  const seen = async (u) => { const c = client(); await c.login(u); return (await c.get('/duties/' + id)).json; };
  assert.equal((await seen(a)).phone, who(b).phone); assert.equal((await seen(b)).phone, who(a).phone); assert.equal((await seen(x)).phone, null);
  const c = client(); await c.login(x); const all = (await c.get('/ledger')).text + (await c.get('/calendar?from=2027-02-01&to=2027-02-28')).text; assert.ok(!all.includes('@x.test') && !all.includes('1234567'));
});
test('passwords: change, wrong current, other devices signed out, email change needs it', async () => {
  const d = dept(2), u = d.ids[1], here = client(), there = client(), next = 'changed-' + crypto.randomUUID(); await here.login(u); await there.login(u);
  assert.equal((await here.post('/password', { current: 'wrong-password', password: next })).status, 400); assert.equal((await here.post('/password', { current: PW, password: 'short' })).status, 400);
  assert.equal((await here.post('/password', { current: PW, password: next })).status, 200);
  assert.equal((await here.get('/mine')).status, 200, 'this device stays in'); assert.equal((await there.get('/mine')).status, 401, 'the other is out');
  assert.equal((await client().login(u)).status, 401, 'old password refused'); assert.equal((await client().login(u, next)).status, 200);
  const p = { name: 'Dr New', phone: '+91 7654321', email: 'moved@x.test' }; const no = await here.put('/profile', p); assert.equal(no.status, 400); assert.equal(no.json.code, 'need_password'); assert.notEqual(who(u).email, 'moved@x.test');
  assert.equal((await here.put('/profile', { ...p, current: next })).status, 200); assert.equal(who(u).email, 'moved@x.test'); assert.equal((await here.put('/profile', { ...p, name: 'Dr Newer' })).status, 200, 'other fields need no password');
});
test('no email set up: reset says so instead of pretending', async () => { assert.equal((await client().post('/forgot', { email: 'a@x.test' })).status, 503); });
test('admin: join, rules, slots, hand over, remove, restore, all in a permanent history', async () => {
  T.setNow(at('2027-02-01', 9)); const d = dept(3), [boss, a, b] = d.ids, c = client(), late = mk(); await c.login(boss); A.join(who(late), d.inst);
  assert.equal((await c.get('/admin')).json.joins.length, 1); await c.post('/admin/joins/' + late, { yes: true }); assert.equal(who(late).member, 'active'); assert.ok(who(late).joined_at);
  assert.equal((await c.put('/admin/rules', { lead: 3, cancel: 999 })).status, 400); assert.equal(get('SELECT lead_min m FROM institutions WHERE id=?', d.inst).m, 120, 'a bad value changes nothing');
  for (const blank of ['', ' ', null, undefined, [], true]) { assert.equal((await c.put('/admin/rules', { lead: 3, cancel: blank })).status, 400, `a limit of ${JSON.stringify(blank)} is refused`); assert.equal((await c.put('/admin/slots', { slots: [{ kind: 'day', start: blank, end: 1200 }] })).status, 400, `a slot starting at ${JSON.stringify(blank)} is refused`); }
  assert.equal(get('SELECT cancel_min m FROM institutions WHERE id=?', d.inst).m, 240, 'a blank limit is not saved as zero');
  await c.put('/admin/rules', { lead: 3, cancel: 6 }); await c.put('/admin/slots', { slots: [{ kind: 'day', start: 480, end: 1200 }, { kind: 'night', start: 1200, end: 480 }] });
  const duty = D.create(who(a), { type: 'need', date: '2027-02-05', slotId: all('SELECT id FROM slots WHERE institution_id=?', d.inst)[0].id }).id;
  assert.equal((await c.post(`/admin/doctors/${a}/remove`)).status, 409, 'live duties block removal'); D.cancel(who(a), duty);
  const gone = client(); await gone.login(a); await c.post(`/admin/doctors/${a}/remove`); assert.equal((await gone.get('/calendar?from=2027-02-01&to=2027-02-02')).status, 403, 'locked out at once');
  await c.post(`/admin/doctors/${a}/restore`); assert.equal((await gone.get('/calendar?from=2027-02-01&to=2027-02-02')).status, 200);
  const log = (await c.get('/admin')).json.log.map((l) => l.action); for (const w of ['approved', 'set the limits: 3 h', 'changed the shift slots (now 2)', 'removed', 'restored']) assert.ok(log.some((l) => l.includes(w)), w);
  await c.post(`/admin/doctors/${b}/make-admin`); assert.equal((await c.get('/admin')).status, 403, 'the old admin is a doctor now'); const nb = client(); await nb.login(b); assert.equal((await nb.get('/admin')).status, 200);
  assert.throws(() => run('UPDATE admin_log SET action=?', 'x'), /permanent/); assert.throws(() => run('DELETE FROM admin_log'), /permanent/);
});
