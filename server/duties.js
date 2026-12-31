// The duty lifecycle: open -> awaiting -> pending -> completed, plus cancelled and expired.
import crypto from 'node:crypto';
import { get, all, run, tx, Fail } from './db.js';
import { now, toUtc, validDate, localDate, span, dayLabel, HOUR, DAY } from './time.js';
import { notify, syncInstitution, syncUser, alertsOn } from './notify.js';

const nameOf = (id) => get('SELECT name FROM users WHERE id=?', id)?.name;
const when = (d) => `${dayLabel(d.date)}, ${span(d)}`;
const label = (d) => (d.type === 'need' ? 'Need duty' : 'Offer duty');
/** Who works the shift: the acceptor of a Need, or the creator of an Offer. */
export const performer = (d) => (d.type === 'need' ? d.acceptor_id : d.creator_id);
export const covered = (d) => (d.type === 'need' ? d.creator_id : d.acceptor_id);
const log = (d, actor, action) => run('INSERT INTO duty_events(duty_id,at,actor_id,action) VALUES(?,?,?,?)', d.id, now(), actor, action);
const move = (d, status, acceptor = d.acceptor_id) => run('UPDATE duties SET status=?, acceptor_id=?, updated_at=? WHERE id=?', status, acceptor, now(), d.id);
const clash = (userId, d, statuses) => get(`SELECT * FROM duties WHERE (creator_id=? OR acceptor_id=?) AND status IN(${statuses}) AND id<>? AND start_at<? AND end_at>? ORDER BY status='open'`, userId, userId, d.id ?? 0, d.end_at, d.start_at);
const LIVE = "'open','awaiting','pending'", HELD = "'awaiting','pending'";

function load(me, id) {
  const d = get('SELECT * FROM duties WHERE id=? AND institution_id=?', id, me.institution_id);
  if (!d) throw new Fail(404, 'That duty no longer exists.');
  return d;
}
const act = (me, id, fn) => { const r = tx(() => { const d = load(me, id); fn(d); return get('SELECT * FROM duties WHERE id=?', d.id); }); syncInstitution(me.institution_id); return r; };
const need = (ok, msg, status = 409, code) => { if (!ok) throw new Fail(status, msg, code); };

export function create(me, { type, date, slotId }) {
  need(type === 'need' || type === 'offer', 'Choose Need duty or Offer duty.', 400);
  need(typeof date === 'string' && validDate(date), 'Pick a date.', 400);
  const id = tx(() => {
    const inst = get('SELECT * FROM institutions WHERE id=?', me.institution_id), s = get('SELECT * FROM slots WHERE id=? AND institution_id=?', slotId, inst.id);
    need(s, 'That time slot was removed. Pick another.', 400);
    const minutes = ((s.end_min - s.start_min) + 1440) % 1440, start_at = toUtc(date, s.start_min, inst.tz), end_at = start_at + minutes * 60e3;
    need(now() <= start_at - inst.lead_min * 60e3, start_at <= now() ? 'That slot has already started.' : `Too late to post: slots need at least ${inst.lead_min / 60} hours’ notice.`);
    need(start_at < now() + 366 * DAY, 'Pick a date within the next year.', 400);
    const c = clash(me.id, { start_at, end_at }, LIVE);
    need(!c, c && `You already have a duty at that time (${when(c)}).`);
    const id = run('INSERT INTO duties(institution_id,type,creator_id,kind,date,start_min,end_min,minutes,start_at,end_at,cancel_min,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', inst.id, type, me.id, s.kind, date, s.start_min, s.end_min, minutes, start_at, end_at, inst.cancel_min, now(), now()).lastInsertRowid;
    const d = get('SELECT * FROM duties WHERE id=?', id);
    log(d, me.id, 'posted');
    for (const u of all("SELECT id FROM users WHERE institution_id=? AND member='active' AND id<>?", inst.id, me.id)) notify(u.id, 'new_duty', `${me.name} ${type === 'need' ? 'needs cover' : 'offers to cover'}`, when(d), `#/calendar?duty=${id}`, d.start_at);
    return id;
  });
  syncInstitution(me.institution_id);
  return get('SELECT * FROM duties WHERE id=?', id);
}

export const accept = (me, id, replace) => act(me, id, (d) => {
  need(d.creator_id !== me.id, 'You can’t accept your own posting.');
  need(d.status === 'open', 'Someone else has just accepted this duty.');
  need(now() < d.start_at, 'This duty has already started.');
  const mine = clash(me.id, d, HELD);
  need(!mine, mine && `You already have a duty at that time (${when(mine)}).`);
  const own = all(`SELECT * FROM duties WHERE creator_id=? AND status='open' AND start_at<? AND end_at>?`, me.id, d.end_at, d.start_at);
  need(!own.length || replace, 'You have your own open posting at this time. Accepting will cancel it.', 409, 'own_open');
  for (const o of own) { move(o, 'cancelled'); log(o, me.id, 'cancelled'); }
  need(!clash(d.creator_id, d, HELD), `${nameOf(d.creator_id)} is already committed at that time.`);
  move(d, 'awaiting', me.id); log(d, me.id, 'accepted');
  notify(d.creator_id, 'accepted', `${me.name} accepted your ${label(d)}`, `${when(d)}. Approve or decline.`, '#/mine', d.start_at);
});

export const approve = (me, id) => act(me, id, (d) => {
  need(d.creator_id === me.id, 'Only the doctor who posted this can approve it.', 403);
  need(d.status === 'awaiting', 'There is nothing to approve any more.');
  need(now() < d.start_at, 'This duty has already started.');
  for (const u of [d.creator_id, d.acceptor_id]) need(!clash(u, d, HELD), `${nameOf(u)} already has a duty at that time.`);
  move(d, 'pending'); log(d, me.id, 'approved');
  const p = performer(d);
  // Under 24 hours' notice: skip the 1-day reminder. The 1-hour one is always queued.
  if (alertsOn && d.start_at - now() >= DAY) run('INSERT INTO reminders(duty_id,user_id,kind,fire_at) VALUES(?,?,?,?)', d.id, p, 'day', d.start_at - DAY);
  if (alertsOn) run('INSERT INTO reminders(duty_id,user_id,kind,fire_at) VALUES(?,?,?,?)', d.id, p, 'hour', Math.max(now(), d.start_at - HOUR));
  notify(d.acceptor_id, 'confirmed', `Duty confirmed with ${me.name}`, `${when(d)}. ${p === d.acceptor_id ? 'You are working this shift.' : `${me.name} is covering you.`}`, '#/mine', d.start_at);
});

export const decline = (me, id) => act(me, id, (d) => {
  need(d.creator_id === me.id, 'Only the doctor who posted this can decline it.', 403);
  need(d.status === 'awaiting', 'There is nothing to decline any more.');
  need(now() < d.start_at, 'This duty has already started.');
  move(d, 'open', null); log(d, me.id, 'declined');
  notify(d.acceptor_id, 'declined', `${me.name} declined`, `${when(d)}. You are not on this duty.`, '#/calendar');
});

export const withdraw = (me, id) => act(me, id, (d) => {
  need(d.status === 'awaiting' && d.acceptor_id === me.id, 'You can only withdraw before it is approved.');
  need(now() < d.start_at, 'This duty has already started.');
  move(d, 'open', null); log(d, me.id, 'withdrew');
  notify(d.creator_id, 'withdrawn', `${me.name} withdrew`, `${when(d)}. Your posting is open again.`);
});

export const cancel = (me, id) => act(me, id, (d) => {
  // Being the admin gives no rights here: only the two doctors on the duty can cancel it.
  need(d.creator_id === me.id || (d.acceptor_id === me.id && d.status === 'pending'), 'Only the doctors on this duty can cancel it.', 403);
  need(['open', 'awaiting', 'pending'].includes(d.status), 'This duty can’t be cancelled any more.');
  if (d.status === 'pending') need(now() <= d.start_at - d.cancel_min * 60e3, `Too late to cancel: it starts in under ${d.cancel_min / 60} hours.`);
  else need(now() < d.start_at, 'This duty has already started.');
  move(d, 'cancelled'); log(d, me.id, 'cancelled');
  run('DELETE FROM reminders WHERE duty_id=?', d.id);
  const other = d.creator_id === me.id ? d.acceptor_id : d.creator_id;
  if (other) notify(other, 'cancelled', `${me.name} cancelled a duty`, `${when(d)}. This shift is no longer covered by the swap.`);
});

// ---- Ledger ----
const digest = (e) => crypto.createHash('sha256').update(JSON.stringify([e.prev_hash, e.seq, e.institution_id, e.duty_id, e.performer_id, e.covered_id, e.kind, e.minutes, e.date, e.start_min, e.end_min, e.reverses, e.posted_at])).digest('hex');
function post(d, reverses = null) {
  const prev = get('SELECT hash FROM ledger WHERE institution_id=? ORDER BY seq DESC LIMIT 1', d.institution_id);
  const e = { seq: (get('SELECT MAX(seq) m FROM ledger').m || 0) + 1, institution_id: d.institution_id, duty_id: d.id, performer_id: performer(d), covered_id: covered(d), kind: d.kind, minutes: d.minutes, date: d.date, start_min: d.start_min, end_min: d.end_min, reverses, posted_at: now(), prev_hash: prev?.hash || '' };
  run('INSERT INTO ledger VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', e.seq, e.institution_id, e.duty_id, e.performer_id, e.covered_id, e.kind, e.minutes, e.date, e.start_min, e.end_min, e.reverses, e.posted_at, e.prev_hash, digest(e));
}
export function verify(institutionId) {
  let prev = '', n = 0;
  for (const e of all('SELECT * FROM ledger WHERE institution_id=? ORDER BY seq', institutionId)) {
    if (e.prev_hash !== prev || e.hash !== digest(e)) return { ok: false, count: n, brokenAt: e.seq };
    prev = e.hash; n++;
  }
  const missing = get("SELECT COUNT(*) c FROM duties d WHERE institution_id=? AND status='completed' AND NOT EXISTS(SELECT 1 FROM ledger l WHERE l.duty_id=d.id AND l.reverses IS NULL)", institutionId).c;
  return { ok: !missing, count: n, head: prev.slice(0, 12) };
}
/** On the cloud version no one can reach the database file, so records already checked since it started aren't checked again on every page. */
const checked = new Map();
export function verifyNew(institutionId) {
  if (process.env.CLOUD !== '1') return verify(institutionId);
  let c = checked.get(institutionId); if (!c) { const v = verify(institutionId); if (!v.ok) return v; const e = get('SELECT seq, hash FROM ledger WHERE institution_id=? ORDER BY seq DESC LIMIT 1', institutionId); c = { seq: e?.seq || 0, hash: e?.hash || '', n: v.count }; }
  for (const e of all('SELECT * FROM ledger WHERE institution_id=? AND seq>? ORDER BY seq', institutionId, c.seq)) { if (e.prev_hash !== c.hash || e.hash !== digest(e)) return { ok: false, count: c.n, brokenAt: e.seq }; c = { seq: e.seq, hash: e.hash, n: c.n + 1 }; }
  checked.set(institutionId, c); return { ok: true, count: c.n, head: c.hash.slice(0, 12) };
}
export function ledgerFor(me) {
  const rows = all(`SELECT l.*, r.status rstatus, r.id rid, r.by_id rby, r.reason, EXISTS(SELECT 1 FROM ledger x WHERE x.reverses=l.seq) undone FROM ledger l LEFT JOIN reversals r ON r.id=(SELECT MAX(id) FROM reversals WHERE seq=l.seq)
    WHERE l.institution_id=? AND (performer_id=? OR covered_id=?) ORDER BY l.start_min, l.seq`, me.institution_id, me.id, me.id);
  const people = all("SELECT id, name, member FROM users WHERE institution_id=? AND id<>? AND member IN('active','deactivated') ORDER BY name", me.institution_id, me.id).map((p) => ({ ...p, day: 0, night: 0, minutes: 0, entries: [] }));
  const by = new Map(people.map((p) => [p.id, p]));
  for (const e of rows) {
    const iWorked = e.performer_id === me.id, p = by.get(iWorked ? e.covered_id : e.performer_id), sign = (iWorked ? 1 : -1) * (e.reverses ? -1 : 1);
    if (!p) continue;
    p[e.kind] += sign; p.minutes += sign * e.minutes;
    p.entries.push({ seq: e.seq, date: e.date, start: e.start_min, end: e.end_min, kind: e.kind, minutes: e.minutes, iWorked, hash: e.hash.slice(0, 8), state: e.reverses ? 'reversal' : e.undone ? 'reversed' : e.rstatus === 'waiting' ? 'waiting' : 'completed', reverses: e.reverses, reversal: e.rstatus === 'waiting' ? { id: e.rid, mine: e.rby === me.id, reason: e.reason } : null });
  }
  for (const p of people) p.entries.sort((a, b) => (a.date === b.date ? b.seq - a.seq : a.date < b.date ? 1 : -1));
  return people;
}
export function askReversal(me, seq, reason) {
  reason = String(reason || '').trim().slice(0, 200);
  need(reason, 'Say what went wrong, so the other doctor can decide.', 400);
  tx(() => {
    const e = get('SELECT * FROM ledger WHERE seq=? AND institution_id=? AND (performer_id=? OR covered_id=?)', seq, me.institution_id, me.id, me.id);
    need(e && !e.reverses, 'That record can’t be reversed.', 404);
    need(!get('SELECT 1 FROM ledger WHERE reverses=?', seq), 'That record is already reversed.');
    need(!get("SELECT 1 FROM reversals WHERE seq=? AND status='waiting'", seq), 'A reversal is already waiting for approval.');
    const to = e.performer_id === me.id ? e.covered_id : e.performer_id;
    run('INSERT INTO reversals(seq,by_id,to_id,reason,created_at) VALUES(?,?,?,?,?)', seq, me.id, to, reason, now());
    notify(to, 'reversal', `${me.name} wants to reverse a duty`, `${when(e)}. Reason: ${reason}`, '#/ledger');
    syncUser(to);
  });
}
export function answerReversal(me, id, yes) {
  tx(() => {
    const r = get("SELECT * FROM reversals WHERE id=? AND to_id=? AND status='waiting'", id, me.id);
    need(r, 'There is nothing to answer any more.', 404);
    run('UPDATE reversals SET status=? WHERE id=?', yes ? 'approved' : 'declined', id);
    const e = get('SELECT * FROM ledger WHERE seq=?', r.seq);
    if (yes) post(get('SELECT * FROM duties WHERE id=?', e.duty_id), e.seq);
    notify(r.by_id, 'reversal_done', `${me.name} ${yes ? 'approved' : 'declined'} your reversal`, `${when(e)}. ${yes ? 'A reversing entry was added.' : 'The record stands.'}`, '#/ledger');
    syncUser(r.by_id);
  });
}

// ---- Clock work ----
export let lastTick = Date.now();
export function tick() {
  const t = now(), changed = new Set();
  tx(() => {
    for (const d of all("SELECT * FROM duties WHERE status IN('open','awaiting') AND start_at<=?", t)) {
      move(d, 'expired'); log(d, null, 'expired'); changed.add(d.institution_id);
      for (const u of [d.creator_id, d.acceptor_id].filter(Boolean)) notify(u, 'expired', 'Duty expired', `${when(d)} was not confirmed before it started.`);
    }
    for (const r of all("SELECT r.*, d.start_at, d.status, d.creator_id, d.acceptor_id, d.type, d.date, d.start_min, d.end_min FROM reminders r JOIN duties d ON d.id=r.duty_id WHERE r.done IS NULL AND r.fire_at<=? ORDER BY r.fire_at", t)) {
      const left = r.start_at - t, skip = r.status !== 'pending' || left <= 0 || (r.kind === 'day' && left <= HOUR);
      run('UPDATE reminders SET done=? WHERE id=?', skip ? 'skipped' : 'sent', r.id);
      if (skip) continue;
      const mins = Math.max(1, Math.round(left / 60e3)), inText = mins >= 1380 ? '1 day' : mins >= 90 ? `${Math.round(mins / 60)} hours` : mins >= 55 ? '1 hour' : `${mins} minutes`;
      notify(r.user_id, r.kind === 'day' ? 'reminder_day' : 'reminder_hour', `Your duty starts in ${inText}`, `${when(r)}. You are covering ${nameOf(covered(r))}.`, '#/mine', Math.min(r.start_at, r.kind === 'day' ? t + 3 * HOUR : r.start_at)); // if email or push is down for hours, “1 day” would be wrong by the time it arrived
    }
    for (const d of all("SELECT * FROM duties WHERE status='pending' AND end_at<=? ORDER BY end_at, id", t)) {
      move(d, 'completed'); log(d, null, 'completed'); post(d); changed.add(d.institution_id);
      for (const [u, o, txt] of [[performer(d), covered(d), 'You covered'], [covered(d), performer(d), 'You were covered by']]) notify(u, 'completed', 'Duty completed', `${when(d)}. ${txt} ${nameOf(o)}. Your duty account is updated.`, '#/ledger');
    }
  });
  lastTick = Date.now();
  for (const i of changed) syncInstitution(i);
}

/** The next moment something is due after t: a reminder, a start or an end. */
export const nextDue = (t) => get(`SELECT MIN(x) x FROM (SELECT MIN(fire_at) x FROM reminders WHERE done IS NULL AND fire_at>?
  UNION ALL SELECT MIN(start_at) FROM duties WHERE status IN('open','awaiting') AND start_at>? UNION ALL SELECT MIN(end_at) FROM duties WHERE status='pending' AND end_at>?)`, t, t, t).x;

/** What a given doctor may see of a duty. Phone numbers only go to the other doctor on it. */
export function view(d, me) {
  const p = (id) => id && { id, name: nameOf(id) }, on = d.creator_id === me.id || d.acceptor_id === me.id, other = d.creator_id === me.id ? d.acceptor_id : d.creator_id;
  return { id: d.id, type: d.type, kind: d.kind, date: d.date, start: d.start_min, end: d.end_min, minutes: d.minutes, startAt: d.start_at, endAt: d.end_at, status: d.status, updatedAt: d.updated_at, cancelMin: d.cancel_min, creator: p(d.creator_id), acceptor: p(d.acceptor_id) || null, mine: d.creator_id === me.id, iWork: on && performer(d) === me.id, on,
    phone: on && other && ['awaiting', 'pending'].includes(d.status) ? get('SELECT phone FROM users WHERE id=?', other).phone : null,
    events: on ? all('SELECT e.at, e.action, u.name FROM duty_events e LEFT JOIN users u ON u.id=e.actor_id WHERE duty_id=? ORDER BY e.id', d.id) : null };
}
export const today = (inst) => localDate(now(), inst.tz);
