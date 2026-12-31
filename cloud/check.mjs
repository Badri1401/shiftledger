// After a deploy: waits until the site answers as healthy and is running the given commit.
//   node cloud/check.mjs <site> <commit>
const [site, commit] = process.argv.slice(2), wait = Number(process.env.WAIT) || 120, until = Date.now() + wait * 1e3; let last = 'no answer';
if (!site || !commit) { console.error('Use: node cloud/check.mjs <site> <commit>'); process.exit(1); }
for (;;) {
  try { const r = await fetch(new URL('/healthz', site), { signal: AbortSignal.timeout(10e3) }), b = r.headers.get('x-build'); last = `status ${r.status}, version ${b}`; if (r.ok && b === commit) break; } catch (e) { last = e.message; }
  if (Date.now() > until) { console.error(`\nNot ready after ${wait} s: ${last}. To go back to the version before: cd cloud && npx wrangler rollback`); process.exit(1); }
  process.stderr.write(`\rWaiting for the new version, ${Math.round((until - Date.now()) / 1e3)} s left (${last})   `); await new Promise((r) => setTimeout(r, 2000));
}
const idle = Number(process.env.IDLE ?? 15); // a quiet database goes to sleep, so check that it also wakes up
for (let i = idle; i > 0; i--) { process.stderr.write(`\rHealthy. Leaving it quiet, then asking again: ${i} s   `); await new Promise((r) => setTimeout(r, 1000)); }
if (idle) { const r = await fetch(new URL('/healthz', site), { signal: AbortSignal.timeout(10e3) }).catch((e) => ({ status: e.message })); if (!r.ok) { console.error(`\nIt stopped answering after ${idle} quiet seconds: ${r.status}. To go back to the version before: cd cloud && npx wrangler rollback`); process.exit(1); } }
console.log(`\n${site} is healthy and running ${commit.slice(0, 7)}`);
