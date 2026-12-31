// Builds the public demo into dist/: a landing page, and the whole app running in the browser on sample data.
import fs from 'node:fs';
import { build } from 'esbuild';
const root = new URL('..', import.meta.url).pathname, out = root + 'dist/', shim = (f) => root + 'site/shims/' + f;
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(root + 'public', out + 'demo', { recursive: true, filter: (f) => !f.endsWith('sw.js') }); // no server, so no push
fs.mkdirSync(out + 'demo/vendor');
for (const [from, to] of [['node_modules/htm/preact/standalone.module.js', 'demo/vendor/preact.js'], ['node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'demo/vendor/font.woff2'], ['node_modules/sql.js/dist/sql-wasm-browser.wasm', 'sqlite.wasm'],
  ['site/demo.js', 'demo/demo.js'], ['site/landing.js', 'landing.js'], ['site/index.html', 'index.html'], ['site/phone.png', 'phone.png'], ['scripts/preview/preview.js', 'preview.js']]) fs.copyFileSync(root + from, out + to);
fs.writeFileSync(out + 'site.css', fs.readFileSync(root + 'scripts/preview/frames.css', 'utf8') + fs.readFileSync(root + 'site/site.css', 'utf8'));
const page = fs.readFileSync(out + 'demo/index.html', 'utf8'), next = page.replace('src="app.js"', 'src="demo.js"').replace('<title>ShiftLedger</title>', '<title>ShiftLedger demo</title>');
if (!next.includes('src="demo.js"')) throw new Error('public/index.html changed: the demo script was not swapped in'); fs.writeFileSync(out + 'demo/index.html', next);
const node = shim('node.js');
const r = await build({ entryPoints: [root + 'site/engine.js'], outfile: out + 'engine.js', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, metafile: true, logLevel: 'warning', define: { 'import.meta.dirname': '"/"' }, inject: [shim('globals.js')],
  alias: { 'better-sqlite3': shim('sqlite.js'), express: shim('express.js'), 'node:crypto': shim('crypto.js'), 'node:util': node, 'node:fs': node, 'node:path': node, 'web-push': node, nodemailer: node } });
const real = Object.keys(r.metafile.inputs).filter((f) => /^(server|scripts)\//.test(f));
console.log(`Built dist/ with the app's own ${real.join(', ')}\nengine.js ${Math.round(fs.statSync(out + 'engine.js').size / 1024)} KB`);
