import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
const { D, T, who, dept, client, at, MIN, DAY, get, run } = await import('./helpers.js'), { metrics } = await import('../server/metrics.js');

// Seven postings whose right answers are worked out by hand below.
T.setNow(at('2027-01-04', 9));
const d = dept(4), [boss, a, b, c] = d.ids, t0 = T.now();
const x = d.post(a, 'need', '2027-01-08', 0), y = d.post(a, 'offer', '2027-01-08', 4); d.post(a, 'need', '2027-01-08', 1); // the third is never accepted
const w = d.post(c, 'need', '2027-01-08', 2), u = d.post(c, 'need', '2027-01-09', 0), v = d.post(c, 'need', '2027-01-09', 1), r = d.post(c, 'need', '2027-01-09', 3);
D.cancel(who(c), v);                                                       // taken back before anyone accepted
T.setNow(t0 + 10 * MIN); for (const id of [x, y, w, u, r]) D.accept(who(b), id);
T.setNow(t0 + 30 * MIN); D.approve(who(a), x); D.approve(who(a), y); D.approve(who(c), w); D.approve(who(c), r); // u is never approved
const early = metrics(d.inst, 30);
T.setNow(at('2027-01-07', 18)); D.tick(); D.cancel(who(b), w);              // 20 hours before it starts
T.setNow(at('2027-01-10', 9)); D.tick();
D.askReversal(who(c), get('SELECT seq FROM ledger WHERE duty_id=?', r).seq, 'Did not happen'); const asked = metrics(d.inst, 30).waitingReversals; D.answerReversal(who(b), get('SELECT id FROM reversals').id, true);
const m = metrics(d.inst, 30), p = (id) => m.people.find((q) => q.id === id);

test('before the shifts: what is confirmed and what still needs cover', () => {
  assert.deepEqual(early.onDuty.map((q) => q.id).sort(), [x, y, w, r].sort()); assert.equal(early.needCover.length, 2); assert.equal(early.now.asked, 0, 'future duties are not results yet');
});
test('department figures', () => {
  const { acceptMs, approveMs, ...n } = m.now;
  assert.deepEqual(n, { asked: 5, covered: 1, uncovered: 4, offers: 1, offersTaken: 1, completed: 2, dayMinutes: 180, nightMinutes: 360, dropped: 1, droppedLate: 1, reversed: 1 });
  assert.equal(Math.round(acceptMs / 1000), 600); assert.equal(Math.round(approveMs / 1000), 1200); assert.equal(asked, 1); assert.equal(m.waitingReversals, 0); assert.equal(m.check.ok, true); assert.equal(m.check.count, 4, 'three completed duties and one reversal');
  assert.deepEqual(m.bySlot.map((s) => [s.start, s.asked, s.covered]), [[480, 2, 1], [660, 1, 0], [840, 1, 0], [1020, 1, 0]]);
});
test('figures per doctor, and the balances cancel out', () => {
  const pick = (q) => [q.dayShifts, q.nightShifts, q.dayMinutes, q.nightMinutes, q.receivedMinutes, q.dropped, q.unanswered, q.reversed, q.balanceMinutes];
  assert.deepEqual(pick(p(a)), [0, 1, 0, 360, 180, 0, 0, 0, 180]); assert.deepEqual(pick(p(b)), [1, 0, 180, 0, 360, 1, 0, 1, -180]);
  assert.deepEqual(pick(p(c)), [0, 0, 0, 0, 0, 0, 1, 0, 0]); assert.equal(m.people.reduce((s, q) => s + q.balanceMinutes, 0), 0);
  for (const q of m.people) assert.equal(q.balanceMinutes, D.ledgerFor(who(q.id)).reduce((s, e) => s + e.minutes, 0), 'matches the doctor’s own account');
});
test('periods: the same results move into “the 30 days before”', () => {
  const later = metrics(d.inst, 30); assert.equal(later.before.completed, 0); T.setNow(at('2027-02-12', 9)); const n = metrics(d.inst, 30); assert.equal(n.now.completed, 0); assert.equal(n.before.completed, 2); assert.equal(metrics(d.inst, 90).now.completed, 2); assert.equal(metrics(d.inst, 0).before, null);
});
test('downloads hold the same numbers, and a name can’t run as a formula', async () => {
  run("UPDATE users SET name='=HYPERLINK(1)' WHERE id=?", b); const s = client(); await s.login(boss); const doctors = (await s.get('/admin/doctors.csv?days=0')).text, duties = (await s.get('/admin/duties.csv')).text.split('\r\n');
  assert.ok(doctors.includes(`"'=HYPERLINK(1)",1,0,3,6,1,0,1,-3`), doctors); assert.equal(duties.length, 8); assert.equal(duties.filter((l) => l.endsWith(',"completed, then reversed"')).length, 1);
  for (const l of duties) assert.equal(l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).filter((x, i, all) => x || i < all.length - 1).length, 11, 'every row fills the same 11 columns: ' + l);
});
