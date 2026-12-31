// Fresh sample data on every start. It uses its own file and never touches the real database.
import fs from 'node:fs';
process.env.DEMO = '1'; process.env.DB_PATH = process.env.DEMO_DB || new URL('../data/demo.db', import.meta.url).pathname; delete process.env.SMTP_URL;
for (const x of ['', '-wal', '-shm']) fs.rmSync(process.env.DB_PATH + x, { force: true });
const k = (await import('web-push')).generateVAPIDKeys(); process.env.VAPID_PUBLIC_KEY ||= k.publicKey; process.env.VAPID_PRIVATE_KEY ||= k.privateKey;
await (await import('./seed.js')).seed();
await import('../server/index.js');
