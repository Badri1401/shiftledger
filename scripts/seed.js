// Sample data: six made-up doctors, a month of finished duties, and a busy calendar ahead.
// It goes through the same functions as the app, so it can't create anything the rules forbid.
import crypto from 'node:crypto';
import { get, all, run } from '../server/db.js';
import { setNow, now, DAY, HOUR, localDate, toUtc } from '../server/time.js';
import * as D from '../server/duties.js';
import * as A from '../server/app.js';

export async function seed() {
  const MIN = 60e3, real = Date.now(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone, who = (id) => get('SELECT * FROM users WHERE id=?', id);
  const step = (t) => { let x = now(); if (x >= t) setNow(t); while (x < t) { x = Math.min(t, D.nextDue(x) ?? t); setNow(x); D.tick(); } };
  step(real - 40 * DAY);
  const pass = await A.hashPw(crypto.randomUUID()); // random: demo doctors are opened from the demo bar
  const [ME, N, R, K, F, S] = ['Arjun Menon', 'Meera Nair', 'Sandeep Rao', 'Karthik Iyer', 'Farah Khan', 'Ananya Das'].map((n, i) => Number(run('INSERT INTO users(name,email,phone,pass,created_at) VALUES(?,?,?,?,?)', 'Dr. ' + n, n.split(' ')[0].toLowerCase() + '@example.com', `+91 00000 0000${i}`, pass, now()).lastInsertRowid));
  A.createInstitution(who(ME), { name: 'Internal Medicine, City Hospital', tz });
  const inst = who(ME).institution_id;
  for (const u of [N, R, K, F, S]) { A.join(who(u), inst); A.decideJoin(who(ME), u, true); }
  const slot = all('SELECT * FROM slots WHERE institution_id=? ORDER BY id', inst), day = (n) => localDate(real + n * DAY, tz);
  const post = (type, by, n, s) => D.create(who(by), { type, date: day(n), slotId: slot[s].id }).id;
  const past = [['need', N, ME, -27, 0], ['need', N, ME, -21, 2], ['offer', N, ME, -18, 1], ['need', N, ME, -13, 4], ['offer', R, ME, -25, 0], ['need', R, ME, -16, 1], ['offer', R, ME, -7, 2], ['need', K, ME, -23, 2], ['offer', K, ME, -11, 5], ['need', F, ME, -20, 0], ['offer', F, ME, -6, 0], ['need', R, N, -15, 4], ['need', S, K, -9, 3], ['offer', ME, N, -3, 3]];
  past.sort((a, b) => a[3] - b[3]);
  for (const [k, [type, by, acc, n, s]] of past.entries()) { const t = toUtc(day(n), slot[s].start_min, tz) - 30 * HOUR; step(t); const id = post(type, by, n, s); step(t + (8 + (k * 37) % 95) * MIN); D.accept(who(acc), id); step(now() + (3 + (k * 11) % 40) * MIN); D.approve(who(by), id); }
  // A few things that went wrong, so the admin's figures have something to show.
  step(toUtc(day(-1), slot[0].start_min, tz) - 30 * HOUR);
  post('need', F, -1, 0); const drop = post('need', K, -1, 2); D.accept(who(S), drop); D.approve(who(K), drop); D.cancel(who(S), drop);
  step(real - 5 * HOUR);
  run('UPDATE notifications SET read_at=? WHERE read_at IS NULL', now());
  step(real - 1 * HOUR);
  const i = [0, 1, 2, 3, 4, 5].map((k) => [k, toUtc(day(0), slot[k].start_min, tz)]).concat([5, 0, 1].map((k) => [k, toUtc(day(1), slot[k].start_min, tz), 1])).filter((x) => x[1] > real + 1.6 * HOUR).sort((a, b) => a[1] - b[1])[0];
  const soon = post('need', R, i[2] || 0, i[0]); D.accept(who(ME), soon); D.approve(who(R), soon);
  const far = post('need', ME, 8, 2); D.accept(who(N), far); D.approve(who(ME), far);
  for (const [t, by, n, s] of [['need', N, 2, 2], ['offer', R, 2, 4], ['offer', K, 4, 1], ['need', S, 5, 4], ['need', N, 6, 5], ['need', R, 6, 0], ['offer', F, 7, 2], ['need', K, 9, 1], ['offer', ME, 10, 4], ['need', F, 11, 5], ['offer', S, 12, 0], ['need', N, 13, 3], ['offer', K, 13, 4], ['need', R, 16, 0], ['offer', N, 18, 2], ['need', F, 20, 4], ['need', S, 24, 1]]) post(t, by, n, s);
  const rev = post('need', F, 3, 0); D.accept(who(S), rev);
  const mine = post('need', ME, 5, 3); D.accept(who(K), mine);
  for (const [n, e] of [['Dr. Nikhil Bose', 'nikhil@example.com']]) { const u = run('INSERT INTO users(name,email,phone,pass,created_at) VALUES(?,?,?,?,?)', n, e, '+91 00000 00009', pass, now()).lastInsertRowid; A.join(who(u), inst); }
  run("UPDATE notifications SET read_at=? WHERE type='new_duty' AND id NOT IN (SELECT MAX(id) FROM notifications WHERE type='new_duty' GROUP BY user_id)", now());
  step(real); D.tick();
}
