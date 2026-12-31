import * as webpush from 'web-push';
import nodemailer from 'nodemailer';
import { get, all, run, Fail } from './db.js';
import { now, HOUR } from './time.js';

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SMTP_URL, MAIL_FROM, APP_URL = 'http://localhost:3000' } = process.env;
// Off by default: the department asked for accounts and the ledger only. ALERTS=on brings back the bell, reminders, push and email.
export const alertsOn = process.env.ALERTS === 'on';
export const pushKey = alertsOn && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY ? VAPID_PUBLIC_KEY : null;
if (pushKey) webpush.setVapidDetails(process.env.VAPID_SUBJECT || APP_URL.replace(/^http:\/\/localhost.*/, 'https://example.com'), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const mail = SMTP_URL ? nodemailer.createTransport(SMTP_URL) : null;
export const emailOn = !!mail;

export const sendMail = (to, subject, text) => mail.sendMail({ from: MAIL_FROM, to, subject, text });
export const appUrl = APP_URL;

export const CATS = ['reminder_day', 'reminder_hour', 'action', 'update', 'broadcast'];
export const CHANNELS = ['app', 'push', 'email'];
const DEFAULTS = { reminder_day: { app: 1, push: 1, email: 1 }, reminder_hour: { app: 1, push: 1, email: 1 }, action: { app: 1, push: 1, email: 1 }, update: { app: 1, push: 0, email: 0 }, broadcast: { app: 1, push: 0, email: 0 } };
export const prefsOf = (u) => ({ ...DEFAULTS, ...(u.prefs ? JSON.parse(u.prefs) : {}) });
export function savePrefs(userId, input) {
  const out = {};
  for (const c of CATS) {
    out[c] = Object.fromEntries(CHANNELS.map((k) => [k, input?.[c]?.[k] ? 1 : 0]));
    if (c !== 'broadcast' && !CHANNELS.some((k) => out[c][k])) throw new Fail(400, 'Keep at least one channel on. Only new duty posts can be muted fully.');
  }
  run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify(out), userId);
  return out;
}

// type -> [category, priority]
const TYPES = {
  join_request: ['action', 'normal'], joined: ['action', 'normal'], join_rejected: ['action', 'normal'], new_duty: ['broadcast', 'low'],
  accepted: ['action', 'high'], declined: ['action', 'high'], withdrawn: ['action', 'high'], confirmed: ['action', 'high'], cancelled: ['action', 'high'],
  expired: ['update', 'normal'], completed: ['update', 'normal'], reversal: ['action', 'high'], reversal_done: ['action', 'normal'],
  reminder_day: ['reminder_day', 'high'], reminder_hour: ['reminder_hour', 'high'], admin: ['action', 'normal'],
};

const streams = new Map();
export const forgetStreams = () => streams.clear();
export function openStream(userId, res) {
  if (!streams.has(userId)) streams.set(userId, new Set());
  streams.get(userId).add(res);
  return () => streams.get(userId)?.delete(res);
}
const send = (userId, event, data) => { for (const res of streams.get(userId) || []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
export const syncInstitution = (id) => { for (const u of all("SELECT id FROM users WHERE institution_id=? AND member='active'", id)) send(u.id, 'sync', {}); };
export const syncUser = (id) => send(id, 'sync', {});

export function notify(userId, type, title, body, link = '#/mine', expiresAt = now() + 24 * HOUR) {
  if (!alertsOn) return;
  const u = get('SELECT * FROM users WHERE id=?', userId), [cat, priority] = TYPES[type], want = prefsOf(u)[cat];
  const push = want.push && pushKey && get('SELECT 1 FROM push_subs WHERE user_id=?', userId), email = want.email && mail;
  // An important alert must land somewhere: fall back to in-app when no chosen channel can deliver.
  const app = want.app || (cat !== 'broadcast' && !push && !email) ? 1 : 0;
  if (!app && !push && !email) return;
  const id = run('INSERT INTO notifications(user_id,type,priority,title,body,link,in_app,created_at) VALUES(?,?,?,?,?,?,?,?)', userId, type, priority, title, body, link, app, now()).lastInsertRowid;
  for (const ch of [push && 'push', email && 'email'].filter(Boolean)) run('INSERT INTO deliveries(notification_id,channel,next_at,expires_at) VALUES(?,?,?,?)', id, ch, now(), expiresAt);
  if (app) send(userId, 'note', { title, body, priority, link });
}

let busy = false;
const BACKOFF = [1, 5, 15, 60];
export async function deliver() {
  if (busy) return; busy = true;
  try {
    for (const d of all("SELECT d.*, n.user_id, n.title, n.body, n.link, n.priority, u.email FROM deliveries d JOIN notifications n ON n.id=d.notification_id JOIN users u ON u.id=n.user_id WHERE d.status='queued' AND d.next_at<=? LIMIT 50", now())) {
      const done = (status, error = null) => run('UPDATE deliveries SET status=?, error=? WHERE id=?', status, error, d.id);
      if (d.expires_at <= now()) { done('expired'); continue; }
      try {
        if (d.channel === 'email') await sendMail(d.email, d.title, `${d.body}\n\n${APP_URL}/${d.link}`);
        else {
          let ok = 0, last;
          for (const s of all('SELECT * FROM push_subs WHERE user_id=?', d.user_id)) {
            try { await webpush.sendNotification(JSON.parse(s.sub), JSON.stringify({ title: d.title, body: d.body, link: d.link }), { TTL: Math.max(60, Math.floor((d.expires_at - now()) / 1000)), urgency: d.priority === 'high' ? 'high' : 'normal', timeout: 10000 }); ok++; }
            catch (e) { last = e; if (e.statusCode === 404 || e.statusCode === 410) run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint); }
          }
          if (!ok) throw last || new Error('no device registered');
        }
        done('sent');
      } catch (e) {
        const wait = BACKOFF[d.attempts];
        if (wait) run('UPDATE deliveries SET attempts=attempts+1, next_at=?, error=? WHERE id=?', now() + wait * 60e3, String(e.message).slice(0, 200), d.id);
        else { done('failed', String(e.message).slice(0, 200)); run('UPDATE notifications SET in_app=1 WHERE id=?', d.notification_id); }
      }
    }
  } finally { busy = false; }
}
