// The real server as its own process: first start, backup, restore from that backup, upgrade of an older database, clean stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import Database from 'better-sqlite3';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftledger-')), root = path.resolve(import.meta.dirname, '..'); process.env.DB_PATH = path.join(dir, 'live.db');
const { D, T, who, dept, at, PW, db, HOUR } = await import('./helpers.js'), { backup, lastBackup } = await import('../server/backup.js');
test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
async function start(file, env = {}) {
  const p = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { PATH: process.env.PATH, DB_PATH: file, PORT: '0', ...env } }); let out = ''; p.stdout.on('data', (x) => { out += x; }); p.stderr.on('data', (x) => { out += x; });
  return { p, out: () => out, stop: () => new Promise((r) => { p.on('exit', (code) => r(code)); p.kill('SIGTERM'); }) };
}
const port = () => 20000 + Math.floor(Math.random() * 20000), ready = async (n, s) => { for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${n}/healthz`); if (r.ok) return; } catch {} await new Promise((r) => setTimeout(r, 50)); } assert.fail('did not start: ' + s.out()); };
const post = (n, url, body) => fetch(`http://127.0.0.1:${n}/api${url}`, { method: 'POST', headers: { 'x-app': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
let copy, doctor;

test('a daily copy is complete, and only the newest 14 stay', async () => {
  T.setNow(at('2026-06-01', 9)); const d = dept(3), [, a, b] = d.ids; doctor = who(a).email; const id = d.post(a, 'need', '2026-06-05', 0); D.accept(who(b), id); D.approve(who(a), id); T.setNow(at('2026-06-05', 12)); D.tick();
  assert.equal(lastBackup(), null); copy = await backup(); assert.ok(fs.existsSync(copy)); assert.equal(await backup(), null, 'once a day'); assert.equal(lastBackup(), new Date().toISOString().slice(0, 10));
  const c = new Database(copy, { readonly: true }); assert.equal(c.pragma('integrity_check', { simple: true }), 'ok'); for (const t of ['users', 'duties', 'ledger', 'duty_events', 'admin_log']) assert.equal(c.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, t); assert.equal(c.prepare('SELECT COUNT(*) c FROM ledger').get().c, 1); c.close();
  const other = path.join(dir, 'b2'); fs.mkdirSync(other); fs.writeFileSync(path.join(other, 'notes.txt'), 'mine'); for (let i = 1; i <= 16; i++) await backup(other, 14, `2026-05-${String(i).padStart(2, '0')}`);
  const left = fs.readdirSync(other).sort(); assert.equal(left.length, 15); assert.ok(left.includes('notes.txt'), 'other files are never deleted'); assert.equal(left.find((f) => f.endsWith('.db')), 'shiftledger-2026-05-03.db');
});
test('the server starts from that backup: sign-in works and the ledger checks out', async () => {
  const file = path.join(dir, 'restored.db'); fs.copyFileSync(copy, file); const n = port(), s = await start(file, { PORT: String(n) }); await ready(n, s);
  const r = await post(n, '/login', { email: doctor, password: PW }); assert.equal(r.status, 200, s.out()); const cookie = r.headers.get('set-cookie').split(';')[0], l = await (await fetch(`http://127.0.0.1:${n}/api/ledger`, { headers: { cookie } })).json(); assert.deepEqual(l.check, { ...l.check, ok: true, count: 1 });
  assert.equal((await post(n, '/demo/as', { id: 1 })).status, 404, 'no demo switch in the real app'); assert.equal((await fetch(`http://127.0.0.1:${n}/preview/`)).status, 404); assert.equal(await s.stop(), 0);
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).filter((f) => f.endsWith('.db')).length, 1);
});
test('an older database is upgraded without losing anyone; a new one starts empty', async () => {
  const old = path.join(dir, 'old.db'); fs.copyFileSync(copy, old); const c = new Database(old); c.exec('DROP TABLE schema_migrations; DROP TABLE admin_log; DROP TABLE resets; ALTER TABLE users DROP COLUMN joined_at'); const users = c.prepare('SELECT COUNT(*) c FROM users').get().c; c.close();
  const n = port(), m = port(), fresh = path.join(dir, 'new', 'x.db'), [s, f] = await Promise.all([start(old, { PORT: String(n) }), start(fresh, { PORT: String(m) })]); await Promise.all([ready(n, s), ready(m, f)]);
  assert.equal((await post(n, '/login', { email: doctor, password: PW })).status, 200); assert.equal((await post(m, '/login', { email: doctor, password: PW })).status, 401); await Promise.all([s.stop(), f.stop()]);
  const e = new Database(old, { readonly: true }); assert.equal(e.prepare('SELECT COUNT(*) c FROM users').get().c, users); assert.ok(e.prepare('PRAGMA table_info(users)').all().some((q) => q.name === 'joined_at')); e.close();
});
