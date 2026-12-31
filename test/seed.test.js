// The public demo builds its sample data on the visitor's own clock, so it has to work at any hour, in any time zone, and on clock-change days.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
const code = `const real = Date.now(), start = Number(process.env.START); Date.now = () => start + (performance.now() | 0);
const { seed } = await import('./scripts/seed.js'); await seed();
const { get } = await import('./server/db.js'), D = await import('./server/duties.js'), { metrics } = await import('./server/metrics.js'), m = metrics(1, 30), c = (s) => get('SELECT COUNT(*) c FROM duties WHERE ' + s).c;
console.log(JSON.stringify([D.verify(1).ok, D.verify(1).count, m.now.completed, m.now.asked, m.now.covered, m.now.dropped, c("creator_id=1 AND acceptor_id=4 AND status='awaiting'"), c("acceptor_id=1 AND status='pending'") >= 1, c("status='open'") >= 15])); process.exit(0);`;
const one = async (tz, start) => { const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { cwd: path.resolve(import.meta.dirname, '..'), env: { PATH: process.env.PATH, TZ: tz, START: String(start), DEMO: '1', DB_PATH: ':memory:' } }); return stdout.trim(); };
const ZONES = (process.env.ALL_HOURS ? 'Asia/Kolkata America/New_York Europe/London Pacific/Auckland Pacific/Honolulu Asia/Kathmandu America/St_Johns UTC' : 'Asia/Kolkata America/New_York Pacific/Auckland').split(' ');
// Mid-year, the US change in March, the European one in October, and New Year.
const DAYS = ['2026-12-31', '2027-03-15', '2027-10-31', ...(process.env.ALL_HOURS ? ['2027-04-05', '2027-11-08', '2028-02-29'] : [])], HOURS = process.env.ALL_HOURS ? Array.from({ length: 24 }, (_, i) => i) : [0, 9, 17, 23];

test('sample data builds at any hour, zone and clock change', async () => {
  const jobs = ZONES.flatMap((z) => DAYS.flatMap((d) => HOURS.map((h) => [z, Date.parse(d + 'T00:00:00Z') + h * 3600e3 + 137e3]))), bad = [], n = jobs.length;
  await Promise.all(Array.from({ length: 5 }, async () => { for (let j; (j = jobs.pop());) { const r = await one(...j).catch((e) => String(e.stderr || e).slice(0, 300)); if (r !== '[true,14,14,10,8,1,1,true,true]') bad.push([j[0], new Date(j[1]).toISOString(), r]); } }));
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} of ${n} starts failed`);
});
