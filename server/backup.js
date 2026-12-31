// One full copy a day next to the database, newest 14 kept. Download them regularly: a copy on the same disk is not enough.
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';

const home = () => path.join(path.dirname(db.name), 'backups'), DATED = /^shiftledger-(\d{4}-\d{2}-\d{2})\.db$/;
const saved = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => DATED.test(f)).sort() : []);
export const lastBackup = () => DATED.exec(saved(home()).at(-1) || '')?.[1] || null;

export async function backup(dir = home(), keep = 14, day = new Date().toISOString().slice(0, 10)) {
  if (!db.name || db.name === ':memory:') return null;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `shiftledger-${day}.db`);
  if (fs.existsSync(file)) return null;
  await db.backup(file + '.part'); fs.renameSync(file + '.part', file); // never leave a half-written copy under the real name
  for (const old of saved(dir).slice(0, -keep)) fs.unlinkSync(path.join(dir, old));
  return file;
}
