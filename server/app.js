import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { get, all, run, tx, Fail } from './db.js';
import { now, setNow, validTz, DAY } from './time.js';
import * as D from './duties.js';
import * as N from './notify.js';
import { metrics, allDuties } from './metrics.js';
import { lastBackup } from './backup.js';

const DEMO = process.env.DEMO === '1', CLOUD = process.env.CLOUD === '1', SECURE = CLOUD || (process.env.APP_URL || '').startsWith('https://');
const root = path.resolve(import.meta.dirname, '..');
const scrypt = promisify(crypto.scrypt), SC = { N: 16384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 }; // an OWASP-listed setting
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// Free cloud plans allow too little computing for a slow password hash. There the browser does the slow part (public/lib.js, 600,000 rounds)
// and sends only its result, which is random enough that one fast, salted hash protects it here.
const quick = (key, salt) => crypto.createHash('sha256').update(salt + ':' + key).digest('hex');
export const hashPw = async (pw) => {
  if (CLOUD) { const s = crypto.randomBytes(16).toString('hex'); return `c1:${s}:${quick(pw, s)}`; }  const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + (await scrypt(pw, salt, 32, SC)).toString('hex'); };
const checkPw = async (pw, stored) => { if (stored.startsWith('c1:')) { const [, s, h] = stored.split(':'); return crypto.timingSafeEqual(Buffer.from(quick(pw, s), 'hex'), Buffer.from(h, 'hex')); } if (CLOUD) return false; const [s, h] = stored.split(':'); return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(s, 'hex'), 32, SC), Buffer.from(h, 'hex')); };
const DUMMY = hashPw(crypto.randomUUID());

const text = (v, name, max = 120, min = 1) => { const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''; if (s.length < min || s.length > max) throw new Fail(400, `Enter ${name}.`); return s; };
const person = (b) => {
  const email = text(b.email, 'your email', 200), phone = text(b.phone, 'your contact number', 24);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Fail(400, 'That email address doesn’t look right.');
  if (!/^\+?[\d\s()-]{7,24}$/.test(phone)) throw new Fail(400, 'That contact number doesn’t look right.');
  return { name: text(b.name, 'your full name', 80, 2), email, phone };
};
const goodPw = (v) => { const pw = String(v || ''); if (CLOUD && !/^k1\.[\w-]{43}$/.test(pw)) throw new Fail(400, 'Reload the page and try again.'); if (pw.length < 10 || pw.length > 200) throw new Fail(400, 'Use a password of at least 10 characters.'); return pw; };
const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN); // Number('') and Number(null) are 0, which would save a blank as zero
const int = (v, lo, hi, msg) => { const n = num(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Fail(400, msg); return n; };

// Demo only: the side-by-side preview signs each frame in separately, so each has its own cookie.
const sidName = (req) => { const v = DEMO && (req.get('x-view') || req.query.view); return /^(phone|tablet)$/.test(v || '') ? 'sid_' + v : 'sid'; };

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', SECURE ? 1 : false);
app.use((req, res, next) => {
  res.set({ 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors " + (DEMO ? "'self'" : "'none'") + "; base-uri 'none'; form-action 'self'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});
app.get('/healthz', (req, res) => { const ok = Date.now() - D.lastTick < 120e3 && get('SELECT 1 x').x === 1; res.status(ok ? 200 : 503).json({ ok }); });

export const api = express.Router();
app.use('/api', api);
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // Browsers can't send this header from another site, which blocks forged requests.
  if (req.method !== 'GET' && req.get('x-app') !== '1') throw new Fail(403, 'Request blocked.');
  next();
}, express.json({ limit: '20kb' }), (req, res, next) => {
  const token = new RegExp(`(?:^|; )${sidName(req)}=([\\w-]+)`).exec(req.headers.cookie || '')?.[1];
  const s = token && get('SELECT * FROM sessions WHERE token=? AND expires_at>?', sha(token), Date.now());
  req.me = s ? get('SELECT * FROM users WHERE id=?', s.user_id) : null; req.sid = s?.token;
  req.body ??= {};
  next();
});
const signIn = (res, userId, name = 'sid') => {
  const token = crypto.randomBytes(32).toString('base64url');
  run('INSERT INTO sessions VALUES(?,?,?)', sha(token), userId, Date.now() + 30 * DAY);
  res.cookie(name, token, { httpOnly: true, sameSite: 'lax', secure: SECURE, maxAge: 30 * DAY, path: '/' });
};
const user = (req, res, next) => { if (!req.me) throw new Fail(401, 'Sign in to continue.'); next(); };
const member = [user, (req, res, next) => { if (req.me.member !== 'active') throw new Fail(403, 'Your admin hasn’t approved you yet.'); next(); }];
const admin = [...member, (req, res, next) => { if (req.me.role !== 'admin') throw new Fail(403, 'Only the admin can do that.'); next(); }];

const tries = new Map();
const limit = (key, max) => { const t = Date.now(), a = (tries.get(key) || []).filter((x) => t - x < 900e3); if (a.length >= max) throw new Fail(429, 'Too many attempts. Wait 15 minutes and try again.'); a.push(t); tries.set(key, a); if (tries.size > 5000) tries.clear(); };

// ---- Accounts ----
api.post('/signup', async (req, res) => {
  limit('s' + req.ip, 30);
  const p = person(req.body), pw = goodPw(req.body.password);
  if (get('SELECT 1 FROM users WHERE email=?', p.email)) throw new Fail(409, 'That email already has an account. Sign in instead.');
  const id = run('INSERT INTO users(name,email,phone,pass,created_at) VALUES(?,?,?,?,?)', p.name, p.email, p.phone, await hashPw(pw), now()).lastInsertRowid;
  signIn(res, id); res.json({});
});
api.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(); limit(req.ip + email, 10);
  const u = get('SELECT * FROM users WHERE email=?', email), ok = await checkPw(String(req.body.password || '').slice(0, 200), u?.pass || await DUMMY);
  if (!u || !ok) throw new Fail(401, 'That email and password don’t match.');
  signIn(res, u.id); res.json({});
});
api.post('/forgot', async (req, res) => {
  if (!N.emailOn) throw new Fail(503, 'Password reset needs email, which isn’t set up on this server yet.');
  const email = String(req.body.email || '').trim().toLowerCase(); limit('f' + req.ip, 10); limit('f' + email, 3);
  const u = get('SELECT * FROM users WHERE email=?', email);
  if (u) {
    const token = resetLink(u.id, 1800e3);
    N.sendMail(u.email, 'Reset your ShiftLedger password', `Open this link within 30 minutes to choose a new password:\n\n${N.appUrl}/#/reset?token=${token}\n\nIf you didn’t ask for this, ignore this email. Your password stays the same.`).catch((e) => console.error('reset email failed:', e.message));
  }
  res.json({}); // the same answer either way, so no one can test which emails have accounts
});
api.post('/reset', async (req, res) => {
  limit('r' + req.ip, 20); const pw = goodPw(req.body.password), r = get('SELECT * FROM resets WHERE token=? AND expires_at>?', sha(String(req.body.token || '')), Date.now());
  if (!r) throw new Fail(400, 'This link has expired or was already used. Ask for a new one.');
  if (CLOUD && get('SELECT email FROM users WHERE id=?', r.user_id).email.toLowerCase() !== String(req.body.email || '').trim().toLowerCase()) throw new Fail(400, 'That isn’t the email this link was made for.');
  const pass = await hashPw(pw);
  tx(() => { if (!run('DELETE FROM resets WHERE token=?', r.token).changes) throw new Fail(400, 'This link was already used.'); run('UPDATE users SET pass=? WHERE id=?', pass, r.user_id); run('DELETE FROM sessions WHERE user_id=?', r.user_id); });
  signIn(res, r.user_id); res.json({});
});
api.post('/password', user, async (req, res) => {
  limit('p' + req.me.id, 10); const pw = goodPw(req.body.password);
  if (!(await checkPw(String(req.body.current || ''), req.me.pass))) throw new Fail(400, 'Your current password isn’t right.');
  run('UPDATE users SET pass=? WHERE id=?', await hashPw(pw), req.me.id); run('DELETE FROM sessions WHERE user_id=? AND token<>?', req.me.id, req.sid); res.json({});
});
api.post('/logout', user, (req, res) => { run('DELETE FROM sessions WHERE token=?', req.sid); res.clearCookie(sidName(req), { path: '/' }); res.json({}); });

api.get('/me', (req, res) => {
  const me = req.me, inst = me?.institution_id && get('SELECT * FROM institutions WHERE id=?', me.institution_id), active = me?.member === 'active';
  res.json({
    now: now(), demo: DEMO ? all("SELECT id, name, role FROM users WHERE member='active' ORDER BY id") : null, pushKey: N.pushKey, emailOn: N.emailOn, alerts: N.alertsOn, cloud: CLOUD,
    me: me && { id: me.id, name: me.name, email: me.email, phone: me.phone, role: me.role, member: me.member, prefs: N.prefsOf(me) },
    institution: inst ? { name: inst.name, tz: inst.tz, leadMin: inst.lead_min, cancelMin: inst.cancel_min, today: D.today(inst), admins: all("SELECT name FROM users WHERE institution_id=? AND role='admin'", inst.id).map((x) => x.name) } : null,
    slots: active ? slots(inst.id) : [], unread: me ? get('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND in_app=1 AND read_at IS NULL', me.id).c : 0,
    todo: active ? get("SELECT COUNT(*) c FROM duties WHERE creator_id=? AND status='awaiting'", me.id).c : 0,
    asks: active ? get("SELECT COUNT(*) c FROM reversals WHERE to_id=? AND status='waiting'", me.id).c : 0,
    joins: active && me.role === 'admin' ? get("SELECT COUNT(*) c FROM users WHERE institution_id=? AND member='pending'", inst.id).c : 0,
  });
});
const slots = (id) => all("SELECT id, kind, start_min AS start, end_min AS end FROM slots WHERE institution_id=? ORDER BY kind, (start_min+960)%1440", id);
api.put('/profile', user, async (req, res) => {
  const p = person(req.body);
  // Email is how a password is reset, so changing it needs the password.
  if (p.email.toLowerCase() !== req.me.email.toLowerCase()) { limit('p' + req.me.id, 10); if (!(await checkPw(String(req.body.current || ''), req.me.pass))) throw new Fail(400, 'Enter your current password to change your email.', 'need_password'); }
  const moved = CLOUD && p.email.toLowerCase() !== req.me.email.toLowerCase() ? await hashPw(goodPw(req.body.next)) : null; // the browser mixes the email into the password, so both change together
  if (get('SELECT 1 FROM users WHERE email=? AND id<>?', p.email, req.me.id)) throw new Fail(409, 'Another account uses that email.');
  run('UPDATE users SET name=?, email=?, phone=?, pass=COALESCE(?,pass) WHERE id=?', p.name, p.email, p.phone, moved, req.me.id); res.json({});
});
api.put('/prefs', user, (req, res) => res.json(N.savePrefs(req.me.id, req.body)));

// ---- Institutions ----
api.get('/institutions', user, (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80).replace(/[\\%_]/g, '\\$&');
  res.json(q.length < 2 ? [] : all(`SELECT DISTINCT i.id, i.name, a.name admin FROM institutions i JOIN users a ON a.institution_id=i.id AND a.role='admin' WHERE i.name LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\' ORDER BY i.name LIMIT 20`, `%${q}%`, `%${q}%`));
});
const free = (me) => { if (me.member !== 'none') throw new Fail(409, 'You already belong to an institution or have a request waiting.'); };
export const DEFAULT_SLOTS = [['day', 480, 660], ['day', 660, 840], ['day', 840, 1020], ['day', 1020, 1200], ['night', 1200, 120], ['night', 120, 480]];
const hours = (v, what) => int(Math.round(num(v) * 60), 0, 168 * 60, `Enter ${what} between 0 and 168 hours.`);
export function createInstitution(me, b) {
  free(me);
  const name = text(b.name, 'the institution name', 120, 3), tz = validTz(b.tz) ? b.tz : 'Asia/Kolkata', lead = hours(b.lead ?? 2, 'a posting limit'), cut = hours(b.cancel ?? 4, 'a cancellation limit');
  return tx(() => {
    if (get('SELECT 1 FROM institutions WHERE name=?', name)) throw new Fail(409, 'An institution with that name exists. Search for it and ask to join.');
    const id = run('INSERT INTO institutions(name,tz,lead_min,cancel_min,created_at) VALUES(?,?,?,?,?)', name, tz, lead, cut, now()).lastInsertRowid;
    for (const s of DEFAULT_SLOTS) run('INSERT INTO slots(institution_id,kind,start_min,end_min) VALUES(?,?,?,?)', id, ...s);
    run("UPDATE users SET institution_id=?, role='admin', member='active', joined_at=? WHERE id=?", id, now(), me.id);
    note({ id: me.id, institution_id: id }, 'created the institution');
    return id;
  });
}
export function join(me, id) {
  free(me);
  const i = get('SELECT * FROM institutions WHERE id=?', id); if (!i) throw new Fail(404, 'That institution no longer exists.');
  run("UPDATE users SET institution_id=?, role='doctor', member='pending' WHERE id=?", id, me.id);
  for (const a of all("SELECT id FROM users WHERE institution_id=? AND role='admin'", id)) { N.notify(a.id, 'join_request', `${me.name} asked to join`, 'Approve or reject the request.', '#/admin?tab=doctors'); N.syncUser(a.id); }
}
const note = (me, action) => run('INSERT INTO admin_log(institution_id,at,actor_id,action) VALUES(?,?,?,?)', me.institution_id, now(), me.id, action);
export function decideJoin(me, id, yes) {
  const u = get("SELECT * FROM users WHERE id=? AND institution_id=? AND member='pending'", id, me.institution_id); if (!u) throw new Fail(404, 'That request is no longer waiting.');
  const name = get('SELECT name FROM institutions WHERE id=?', me.institution_id).name;
  note(me, `${yes ? 'approved' : 'rejected'} ${u.name}`);
  if (yes) { run("UPDATE users SET member='active', joined_at=? WHERE id=?", now(), id); N.notify(id, 'joined', 'You’re approved', `You can now use the ${name} calendar.`, '#/calendar'); }
  else { run("UPDATE users SET member='none', institution_id=NULL WHERE id=?", id); N.notify(id, 'join_rejected', 'Request not approved', `${name} did not approve your request.`, '#/'); }
  N.syncUser(id); N.syncInstitution(me.institution_id);
}
api.post('/institutions', user, (req, res) => { createInstitution(req.me, req.body); res.json({}); });
api.post('/join', user, (req, res) => { join(req.me, req.body.id); res.json({}); });
api.post('/join/withdraw', user, (req, res) => { run("UPDATE users SET member='none', institution_id=NULL WHERE id=? AND member='pending'", req.me.id); res.json({}); });

// ---- Duties ----
const show = (req, d) => D.view(d, req.me);
api.get('/calendar', member, (req, res) => {
  const { from, to } = req.query;
  // Everyone sees what is open or in review. A confirmed duty is shown only to the two doctors in it, until it ends.
  const f = String(from), t = String(to), open = all("SELECT * FROM duties WHERE institution_id=? AND status IN('open','awaiting') AND start_at>? AND date BETWEEN ? AND ?", req.me.institution_id, now(), f, t);
  const mine = all("SELECT * FROM duties WHERE (creator_id=? OR acceptor_id=?) AND status='pending' AND end_at>? AND date BETWEEN ? AND ?", req.me.id, req.me.id, now(), f, t);
  res.json([...open, ...mine].sort((x, y) => x.start_at - y.start_at || x.id - y.id).map((d) => show(req, d)));
});
api.get('/mine', member, (req, res) => res.json([
  ...all("SELECT * FROM duties WHERE (creator_id=? OR acceptor_id=?) AND status IN('open','awaiting','pending') ORDER BY start_at", req.me.id, req.me.id),
  ...all("SELECT * FROM duties WHERE (creator_id=? OR acceptor_id=?) AND status IN('completed','cancelled','expired') ORDER BY updated_at DESC, id DESC LIMIT 30", req.me.id, req.me.id)].map((d) => show(req, d))));
api.get('/duties/:id', member, (req, res) => {
  const d = get('SELECT * FROM duties WHERE id=? AND institution_id=?', req.params.id, req.me.institution_id), on = d && [d.creator_id, d.acceptor_id].includes(req.me.id);
  if (!d || !(on || ['open', 'awaiting'].includes(d.status))) throw new Fail(404, 'That duty is no longer on the calendar.');
  res.json(show(req, d));
});
api.post('/duties', member, (req, res) => res.json(show(req, D.create(req.me, req.body))));
for (const a of ['approve', 'decline', 'withdraw', 'cancel']) api.post(`/duties/:id/${a}`, member, (req, res) => res.json(show(req, D[a](req.me, req.params.id))));
api.post('/duties/:id/accept', member, (req, res) => res.json(show(req, D.accept(req.me, req.params.id, req.body.replace === true))));

// ---- Ledger ----
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const cell = (s) => `"${String(s).replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1")}"`; // the apostrophe stops a spreadsheet running a name as a formula
const csv = (res, name, head, rows) => res.type('text/csv').attachment(name).send('\ufeff' + [head, ...rows].map((r) => r.join(',')).join('\r\n'));
api.get('/ledger', member, (req, res) => res.json({ people: D.ledgerFor(req.me), check: D.verifyNew(req.me.institution_id) }));
api.post('/ledger/:seq/reversal', member, (req, res) => { D.askReversal(req.me, req.params.seq, req.body.reason); res.json({}); });
api.post('/reversals/:id', member, (req, res) => { D.answerReversal(req.me, req.params.id, req.body.yes === true); res.json({}); });
api.get('/ledger.csv', member, (req, res) => {
  const rows = D.ledgerFor(req.me).flatMap((p) => p.entries.map((e) => [e.date, hhmm(e.start), hhmm(e.end), e.kind, e.minutes / 60, cell(e.iWorked ? req.me.name : p.name), cell(e.iWorked ? p.name : req.me.name), cell(e.state), e.seq, e.hash])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  csv(res, 'duty-account.csv', ['Date', 'Start', 'End', 'Type', 'Hours', 'Worked by', 'Covered for', 'Status', 'Record', 'Check code'], rows);
});

// ---- Notifications ----
api.get('/notifications', user, (req, res) => res.json(all('SELECT id, type, priority, title, body, link, created_at AS at, read_at AS readAt FROM notifications WHERE user_id=? AND in_app=1 ORDER BY id DESC LIMIT 40', req.me.id)));
api.post('/notifications/read', user, (req, res) => { req.body.id ? run('UPDATE notifications SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL', now(), req.body.id, req.me.id) : run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', now(), req.me.id); res.json({}); });
api.post('/push', user, (req, res) => {
  const s = req.body; let host; try { host = new URL(s.endpoint); } catch { throw new Fail(400, 'This device could not be registered.'); }
  if (host.protocol !== 'https:' || !s.keys?.p256dh || !s.keys?.auth) throw new Fail(400, 'This device could not be registered.');
  run('INSERT INTO push_subs VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, sub=excluded.sub', s.endpoint, req.me.id, JSON.stringify({ endpoint: s.endpoint, keys: s.keys })); res.json({});
});
api.post('/push/remove', user, (req, res) => { run('DELETE FROM push_subs WHERE endpoint=? AND user_id=?', String(req.body.endpoint), req.me.id); res.json({}); });
api.get('/stream', user, (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); res.write('retry: 3000\n\n');
  const close = N.openStream(req.me.id, res), beat = setInterval(() => res.write(': \n\n'), 25e3);
  req.on('close', () => { clearInterval(beat); close(); });
});

// ---- Admin: rules and people only. There is deliberately no route that touches a duty. ----
api.get('/admin', admin, (req, res) => res.json({ backup: DEMO ? null : lastBackup(), joins: all("SELECT id, name, email, phone FROM users WHERE institution_id=? AND member='pending' ORDER BY id", req.me.institution_id), doctors: all("SELECT id, name, role, email, phone, member, joined_at AS joinedAt FROM users WHERE institution_id=? AND member IN('active','deactivated') ORDER BY member, name", req.me.institution_id),
  log: all('SELECT l.at, l.action, u.name FROM admin_log l JOIN users u ON u.id=l.actor_id WHERE l.institution_id=? ORDER BY l.id DESC LIMIT 30', req.me.institution_id) }));
const period = (v) => ([30, 90].includes(Number(v)) ? Number(v) : 0);
api.get('/admin/metrics', admin, (req, res) => { const m = metrics(req.me.institution_id, period(req.query.days)); res.json({ ...m, needCover: m.needCover.map(row), onDuty: m.onDuty.map(row) }); });
const row = (d) => { const n = (id) => id && get('SELECT name FROM users WHERE id=?', id).name; return { id: d.id, date: d.date, start: d.start_min, end: d.end_min, kind: d.kind, status: d.status, startAt: d.start_at, creator: n(d.creator_id), works: n(D.performer(d)), covers: n(D.covered(d)) }; };
api.get('/admin/duties.csv', admin, (req, res) => { const n = (id) => (id ? cell(get('SELECT name FROM users WHERE id=?', id).name) : ''); csv(res, 'department-duties.csv', ['Date', 'Start', 'End', 'Type', 'Hours', 'Posted as', 'Posted by', 'Accepted by', 'Worked by', 'Covered for', 'Status'], allDuties(req.me.institution_id).map((d) => [d.date, hhmm(d.start_min), hhmm(d.end_min), d.kind, d.minutes / 60, d.type, n(d.creator_id), n(d.acceptor_id), d.app_at ? n(D.performer(d)) : '', d.app_at ? n(D.covered(d)) : '', cell(d.reversed ? 'completed, then reversed' : d.status)])); });
api.get('/admin/doctors.csv', admin, (req, res) => csv(res, 'department-doctors.csv', ['Doctor', 'Day shifts', 'Night shifts', 'Hours worked', 'Hours covered by others', 'Cancelled after confirming', 'Left unanswered', 'Reversed', 'Balance hours, all time'], metrics(req.me.institution_id, period(req.query.days)).people.map((p) => [cell(p.name), p.dayShifts, p.nightShifts, (p.dayMinutes + p.nightMinutes) / 60, p.receivedMinutes / 60, p.dropped, p.unanswered, p.reversed, p.balanceMinutes / 60])));
api.post('/admin/joins/:id', admin, (req, res) => { decideJoin(req.me, req.params.id, req.body.yes === true); res.json({}); });
api.put('/admin/rules', admin, (req, res) => { const a = hours(req.body.lead, 'a posting limit'), b = hours(req.body.cancel, 'a cancellation limit'); run('UPDATE institutions SET lead_min=?, cancel_min=? WHERE id=?', a, b, req.me.institution_id); note(req.me, `set the limits: ${a / 60} h to post, ${b / 60} h to cancel`); N.syncInstitution(req.me.institution_id); res.json({}); });
api.put('/admin/slots', admin, (req, res) => {
  const list = Array.isArray(req.body.slots) ? req.body.slots : [];
  if (!list.length || list.length > 24) throw new Fail(400, 'Keep between 1 and 24 slots.');
  const seen = new Set(), rows = list.map((s) => { const a = int(s.start, 0, 1439, 'Enter a start time for every slot.'), b = int(s.end, 0, 1439, 'Enter an end time for every slot.'); if (a === b) throw new Fail(400, 'A slot can’t start and end at the same time.'); if (seen.has(a + '-' + b)) throw new Fail(400, 'Two slots have the same times.'); seen.add(a + '-' + b); return [s.kind === 'night' ? 'night' : 'day', a, b]; });
  tx(() => { run('DELETE FROM slots WHERE institution_id=?', req.me.institution_id); for (const r of rows) run('INSERT INTO slots(institution_id,kind,start_min,end_min) VALUES(?,?,?,?)', req.me.institution_id, ...r); note(req.me, `changed the shift slots (now ${rows.length})`); });
  N.syncInstitution(req.me.institution_id); res.json({});
});
const colleague = (req) => { const u = get("SELECT * FROM users WHERE id=? AND institution_id=? AND member='active' AND id<>?", req.params.id, req.me.institution_id, req.me.id); if (!u) throw new Fail(404, 'That doctor is not in your institution.'); return u; };
api.post('/admin/doctors/:id/make-admin', admin, (req, res) => { const u = colleague(req); tx(() => { run("UPDATE users SET role='admin' WHERE id=?", u.id); run("UPDATE users SET role='doctor' WHERE id=?", req.me.id); note(req.me, `made ${u.name} the admin`); N.notify(u.id, 'admin', 'You are now the admin', `${req.me.name} handed the admin role to you.`, '#/admin'); }); N.syncInstitution(req.me.institution_id); res.json({}); });
api.post('/admin/doctors/:id/remove', admin, (req, res) => {
  const u = colleague(req), n = get("SELECT COUNT(*) c FROM duties WHERE (creator_id=? OR acceptor_id=?) AND status IN('open','awaiting','pending')", u.id, u.id).c;
  if (n) throw new Fail(409, `${u.name} still has ${n} live ${n === 1 ? 'duty' : 'duties'}. Remove them once those finish or are cancelled.`);
  run("UPDATE users SET member='deactivated' WHERE id=?", u.id); note(req.me, `removed ${u.name}`); N.syncUser(u.id); N.syncInstitution(req.me.institution_id); res.json({});
});

export function resetLink(userId, ms) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM resets WHERE user_id=? OR expires_at<?', userId, Date.now()); run('INSERT INTO resets VALUES(?,?,?)', sha(token), userId, Date.now() + ms); return token;
}
// For a doctor who forgot their password. The admin hands the link over in person or by phone, and it stays in the permanent history.
api.post('/admin/doctors/:id/reset-link', admin, (req, res) => { const u = colleague(req), token = resetLink(u.id, DAY); note(req.me, `made a password reset link for ${u.name}`); N.syncInstitution(req.me.institution_id); res.json({ token }); });
api.post('/admin/doctors/:id/restore', admin, (req, res) => {
  const u = get("SELECT * FROM users WHERE id=? AND institution_id=? AND member='deactivated'", req.params.id, req.me.institution_id); if (!u) throw new Fail(404, 'That doctor is not in the removed list.');
  run("UPDATE users SET member='active' WHERE id=?", u.id); note(req.me, `restored ${u.name}`); N.syncUser(u.id); N.syncInstitution(req.me.institution_id); res.json({});
});

// ---- Demo only: switch doctor without a password, and move the clock ----
if (DEMO) {
  api.post('/demo/as', (req, res) => { const u = get("SELECT id FROM users WHERE id=? AND member='active'", req.body.id); if (!u) throw new Fail(404, 'No such demo doctor.'); if (req.sid) run('DELETE FROM sessions WHERE token=?', req.sid); signIn(res, u.id, sidName(req)); res.json({}); });
  app.use('/preview', express.static(path.join(root, 'scripts/preview')));
  api.post('/demo/skip', (req, res) => { const end = now() + int(req.body.minutes, 1, 10080, 'Skip 1 minute to 7 days.') * 60e3; for (let t = now(); t < end;) { t = Math.min(end, D.nextDue(t) ?? end); setNow(t); D.tick(); } N.syncInstitution(req.me?.institution_id); res.json({}); });
}
api.use((req, res) => { throw new Fail(404, 'Not found.'); });

app.get('/vendor/preact.js', (req, res) => res.sendFile(path.join(root, 'node_modules/htm/preact/standalone.module.js')));
app.get('/vendor/font.woff2', (req, res) => res.sendFile(path.join(root, 'node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2'), { maxAge: '30d' }));
app.use(express.static(path.join(root, 'public'), { cacheControl: true, maxAge: 0 }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof Fail) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'That request wasn’t valid.' });
  console.error(err); res.status(500).json({ error: 'Something went wrong on the server. Nothing was changed.' });
});
