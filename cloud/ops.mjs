// For whoever maintains the live site. Run new-key once; it fills in cloud/.env, which git ignores.
//   npm run live new-key <address>    makes the maintenance key and gives it to Cloudflare
//   npm run live backup               saves a full copy in data/backups/
//   npm run live load <file>          loads a copy into a new, empty database
//   npm run live reset-link <email>   for an admin who forgot their password
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const { SITE, MAINTAIN_KEY } = process.env, [what, arg] = process.argv.slice(2), stop = (m) => { console.error(m); process.exit(1); };
if (what === 'new-key') { // replaces any earlier key, so other maintainers need the new cloud/.env
  if (!/^https:\/\/[^/]+\/?$/.test(arg || '')) stop('Add the site address, for example: npm run live new-key https://shiftledger.YOUR-NAME.workers.dev');
  const key = crypto.randomBytes(32).toString('base64url'), here = new URL('.', import.meta.url).pathname, r = spawnSync('npx', ['wrangler', 'secret', 'put', 'MAINTAIN_KEY'], { cwd: here, input: key, stdio: ['pipe', 'inherit', 'inherit'] });
  if (r.status) stop('Cloudflare did not take the key, so nothing was saved.');
  fs.writeFileSync(here + '.env', `SITE=${arg}\nMAINTAIN_KEY=${key}\n`, { mode: 0o600 }); fs.chmodSync(here + '.env', 0o600);
  console.log('Saved in cloud/.env. Keep a copy in a password manager, and never put it in GitHub.'); process.exit();
}
if (!SITE || !MAINTAIN_KEY) stop('Run this first: npm run live new-key <site address>');
const ask = async (method, path, body) => { const r = await fetch(new URL('/ops/' + path, SITE), { method, headers: { authorization: 'Bearer ' + MAINTAIN_KEY }, body }); const t = await r.text(); if (!r.ok) stop(r.status === 404 && t === 'Not found' ? 'The site refused the key.' : JSON.parse(t).error); return JSON.parse(t); };
if (what === 'backup') {
  const d = await ask('GET', 'backup'), dir = new URL('../data/backups/', import.meta.url).pathname, f = `${dir}live-${d.savedAt.slice(0, 19).replace(/:/g, '')}.json`; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(d), { mode: 0o600 });
  console.log(`Saved ${f}\n${d.tables.users.length} accounts, ${d.tables.duties.length} duties, ${d.tables.ledger.length} records. It holds personal details, so keep it private.`);
} else if (what === 'load' && arg) console.log('Loaded:', await ask('POST', 'load', fs.readFileSync(arg)));
else if (what === 'reset-link' && arg) console.log(`Works once, for 24 hours:\n${new URL('/#/reset?token=' + (await ask('POST', 'reset-link', JSON.stringify({ email: arg }))).token, SITE)}`);
else stop('Use: new-key <address>, backup, load <file>, or reset-link <email>');
