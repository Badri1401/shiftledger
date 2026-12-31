// Prepares cloud/out/: the screens, and the same server/ files bundled for Cloudflare.
import fs from 'node:fs';
import { build } from 'esbuild';
const root = new URL('..', import.meta.url).pathname, out = root + 'cloud/out/', none = root + 'site/shims/node.js';
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(root + 'public', out + 'site', { recursive: true }); fs.mkdirSync(out + 'site/vendor');
fs.copyFileSync(root + 'node_modules/htm/preact/standalone.module.js', out + 'site/vendor/preact.js');
fs.copyFileSync(root + 'node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', out + 'site/vendor/font.woff2');
fs.writeFileSync(out + 'site/_headers', `/*\n  Content-Security-Policy: default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n  Strict-Transport-Security: max-age=31536000\n/vendor/font.woff2\n  Cache-Control: public, max-age=2592000\n`);
// The faster address (cloud/pages/): the same screens, and a few lines that hand everything else to the app above.
fs.cpSync(out + 'site', out + 'pages', { recursive: true });
fs.writeFileSync(out + 'pages/_routes.json', JSON.stringify({ version: 1, include: ['/api/*', '/ops/*', '/healthz'], exclude: [] }));
fs.writeFileSync(out + 'pages/_worker.js', 'export default { fetch: (req, env) => env.APP.fetch(req) };\n');
fs.writeFileSync(out + 'pages/404.html', '<!doctype html><meta charset="utf-8"><title>Not found</title><p>Not found</p>\n');
const r = await build({ entryPoints: [root + 'cloud/worker.js'], outfile: out + 'worker.js', bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', metafile: true, logLevel: 'warning', define: { 'import.meta.dirname': '"/"', BUILD: JSON.stringify(process.env.GITHUB_SHA || 'local') }, external: ['cloudflare:workers', 'node:crypto', 'node:util'],
  alias: { 'better-sqlite3': root + 'cloud/sqlite.js', express: root + 'site/shims/express.js', 'node:fs': none, 'node:path': none, 'web-push': none, nodemailer: none } });
console.log(`Built cloud/out/ (${Math.round(Object.values(r.metafile.outputs)[0].bytes / 1024)} KB of code)`);
