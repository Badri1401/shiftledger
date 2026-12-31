// Read-only figures for the admin. Nothing here can change a duty.
import { get, all } from './db.js';
import { now, DAY } from './time.js';
import { performer, covered, verify } from './duties.js';

const median = (a) => { if (!a.length) return null; a.sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
/** Every duty with what happened to it. Times come from the permanent history, not from the current row. */
const rowsOf = (inst, from, to) => all(`SELECT d.*, (SELECT MAX(at) FROM duty_events WHERE duty_id=d.id AND action='accepted') acc_at, (SELECT MAX(at) FROM duty_events WHERE duty_id=d.id AND action='approved') app_at,
  (SELECT actor_id FROM duty_events WHERE duty_id=d.id AND action='cancelled' ORDER BY id DESC LIMIT 1) cancelled_by, EXISTS(SELECT 1 FROM ledger l JOIN ledger r ON r.reverses=l.seq WHERE l.duty_id=d.id) reversed
  FROM duties d WHERE institution_id=? AND start_at>=? AND start_at<? ORDER BY start_at, id`, inst, from, to);

function summary(rows) {
  const did = (d) => (d.status === 'completed' || d.status === 'pending') && !d.reversed, done = rows.filter((d) => d.status === 'completed' && !d.reversed), dropped = rows.filter((d) => d.status === 'cancelled' && d.app_at);
  // A request the poster took back before anyone was confirmed is not a coverage failure, so it is left out.
  const asked = rows.filter((d) => d.type === 'need' && !(d.status === 'cancelled' && !d.app_at)), sum = (k) => done.filter((d) => d.kind === k).reduce((a, d) => a + d.minutes, 0), ok = rows.filter((d) => d.app_at);
  const offers = rows.filter((d) => d.type === 'offer' && !(d.status === 'cancelled' && !d.app_at));
  return { asked: asked.length, covered: asked.filter(did).length, uncovered: asked.filter((d) => !did(d)).length, offers: offers.length, offersTaken: offers.filter(did).length, completed: done.length, dayMinutes: sum('day'), nightMinutes: sum('night'),
    dropped: dropped.length, droppedLate: dropped.filter((d) => d.updated_at > d.start_at - DAY).length, reversed: rows.filter((d) => d.reversed).length, acceptMs: median(ok.map((d) => d.acc_at - d.created_at)), approveMs: median(ok.map((d) => d.app_at - d.acc_at)) };
}

export function metrics(inst, days) {
  const t = now(), from = days ? t - days * DAY : 0, rows = rowsOf(inst, from, t);
  const people = all("SELECT id, name, member FROM users WHERE institution_id=? AND member IN('active','deactivated') ORDER BY name", inst).map((u) => ({ ...u, dayShifts: 0, nightShifts: 0, dayMinutes: 0, nightMinutes: 0, receivedMinutes: 0, dropped: 0, unanswered: 0, reversed: 0, balanceMinutes: 0 }));
  const by = new Map(people.map((p) => [p.id, p])), add = (id, k, n) => { const p = by.get(id); if (p) p[k] += n; };
  for (const d of rows) {
    if (d.status === 'completed' && !d.reversed) { add(performer(d), d.kind + 'Shifts', 1); add(performer(d), d.kind + 'Minutes', d.minutes); add(covered(d), 'receivedMinutes', d.minutes); }
    if (d.reversed) add(performer(d), 'reversed', 1);
    if (d.status === 'cancelled' && d.app_at) add(d.cancelled_by, 'dropped', 1);
    if (d.status === 'expired' && d.acceptor_id) add(d.creator_id, 'unanswered', 1);
  }
  for (const e of all('SELECT performer_id p, covered_id c, minutes*(CASE WHEN reverses IS NULL THEN 1 ELSE -1 END) m FROM ledger WHERE institution_id=?', inst)) { add(e.p, 'balanceMinutes', e.m); add(e.c, 'balanceMinutes', -e.m); }
  const slots = new Map();
  for (const d of rows) if (d.type === 'need' && !(d.status === 'cancelled' && !d.app_at)) { const k = d.start_min + '-' + d.end_min, s = slots.get(k) || { start: d.start_min, end: d.end_min, kind: d.kind, asked: 0, covered: 0 }; s.asked++; if (['completed', 'pending'].includes(d.status) && !d.reversed) s.covered++; slots.set(k, s); }
  const ahead = rowsOf(inst, t + 1, t + 7 * DAY);
  return { days, now: summary(rows), before: days ? summary(rowsOf(inst, from - days * DAY, from)) : null, people: people.filter((p) => p.member === 'active' || p.dayShifts + p.nightShifts + p.receivedMinutes + p.balanceMinutes),
    needCover: ahead.filter((d) => d.type === 'need' && ['open', 'awaiting'].includes(d.status)), onDuty: ahead.filter((d) => d.status === 'pending'), bySlot: [...slots.values()].sort((a, b) => b.asked - a.asked || a.start - b.start), check: verify(inst), waitingReversals: get("SELECT COUNT(*) c FROM reversals r JOIN ledger l ON l.seq=r.seq WHERE l.institution_id=? AND r.status='waiting'", inst).c };
}
export const allDuties = (inst) => rowsOf(inst, 0, Number.MAX_SAFE_INTEGER);
