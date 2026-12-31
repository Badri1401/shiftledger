import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DB_PATH = ':memory:';
const { D, T, get, all, who, dept, client, at, PW } = await import('./helpers.js'), { exportAll, importAll } = await import('../server/transfer.js');
T.setNow(at('2026-06-01', 9)); const d = dept(3), [boss, a, b] = d.ids, id = d.post(a, 'need', '2026-06-05', 0); D.accept(who(b), id); D.approve(who(a), id); T.setNow(at('2026-06-05', 12)); D.tick(); d.post(b, 'offer', '2026-06-20', 4);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftledger-')); test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const load = async (data) => { const f = path.join(dir, 'b.json'); fs.writeFileSync(f, JSON.stringify(data)); return (await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs'; const { importAll, exportAll } = await import('./server/transfer.js'); try { importAll(JSON.parse(fs.readFileSync(process.env.F))); console.log(JSON.stringify(exportAll().tables)); } catch (e) { console.log('refused: ' + e.message, exportAll().tables.users.length); }`], { cwd: path.resolve(import.meta.dirname, '..'), env: { PATH: process.env.PATH, DB_PATH: ':memory:', F: f }, maxBuffer: 1e8 })).stdout.trim(); };

test('a backup loads into an empty database, exactly the same, without sign-ins', async () => {
  await client().login(a); const copy = exportAll(); assert.ok(!('sessions' in copy.tables) && !('resets' in copy.tables)); assert.equal(copy.tables.ledger.length, 1); assert.deepEqual(JSON.parse(await load(copy)), JSON.parse(JSON.stringify(copy.tables)));
});
test('it refuses a database with data, a changed record, and other files', async () => {
  assert.throws(() => importAll(exportAll()), /already has data/); const bad = JSON.parse(JSON.stringify(exportAll())); bad.tables.ledger[0].minutes = 999; assert.match(await load(bad), /^refused: .*fails its check.* 0$/); assert.match(await load({ hello: 1 }), /^refused: That isn’t/);
});
test('admin reset link: right people only, works once, signs out old devices, stays in the history', async () => {
  const boss2 = client(), old = client(), doc = client(); await boss2.login(boss); await old.login(a); await doc.login(b); const outsider = dept(2); assert.equal((await doc.post(`/admin/doctors/${a}/reset-link`)).status, 403); assert.equal((await boss2.post(`/admin/doctors/${outsider.ids[1]}/reset-link`)).status, 404);
  const { token } = (await boss2.post(`/admin/doctors/${a}/reset-link`)).json, next = 'new-' + crypto.randomUUID(); assert.equal((await old.get('/mine')).status, 200, 'making a link changes nothing yet'); assert.equal((await client().post('/reset', { token, password: next })).status, 200); assert.equal((await old.get('/mine')).status, 401); assert.equal((await client().login(a)).status, 401); assert.equal((await client().login(a, next)).status, 200); assert.equal((await client().post('/reset', { token, password: next })).status, 400);
  assert.ok((await boss2.get('/admin')).json.log[0].action.includes('made a password reset link for ' + who(a).name));
});
test('alerts are off unless switched on: nothing is written, the badge still counts', async () => {
  assert.equal(get('SELECT COUNT(*) c FROM notifications').c, 0); assert.equal(get('SELECT COUNT(*) c FROM reminders').c, 0); T.setNow(at('2026-06-06', 9)); const x = d.post(b, 'need', '2026-06-25', 0); D.accept(who(boss), x); const c = client(); await c.login(b); const me = (await c.get('/me')).json; assert.equal(me.alerts, false); assert.equal(me.todo, 1);
});
