// A full copy of the data as one JSON file, and loading it into an empty database. Sign-ins and unused reset links are left out.
import { db, get, all, run, tx, Fail } from './db.js';
import { verify } from './duties.js';

const SKIP = ['sessions', 'resets', 'push_subs', 'deliveries', 'schema_migrations'];
const tables = () => all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid").map((t) => t.name).filter((t) => !SKIP.includes(t));
export const exportAll = () => ({ format: 1, savedAt: new Date().toISOString(), migration: get('SELECT MAX(id) m FROM schema_migrations').m, tables: Object.fromEntries(tables().map((t) => [t, all(`SELECT * FROM ${t} ORDER BY rowid`)])) });

export function importAll(data) {
  if (data?.format !== 1 || !data.tables?.users) throw new Fail(400, 'That isn’t a ShiftLedger backup.');
  if (get('SELECT 1 x FROM users LIMIT 1')) throw new Fail(409, 'This database already has data. A backup can only be loaded into an empty one.');
  return tx(() => {
    const count = {};
    for (const t of tables()) {
      const known = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)), rows = data.tables[t] || []; count[t] = rows.length;
      for (const r of rows) { const k = Object.keys(r); if (!k.every((c) => known.has(c))) throw new Fail(400, `The backup is newer than this version of the app (${t}).`); run(`INSERT INTO ${t}(${k}) VALUES(${k.map(() => '?')})`, ...k.map((c) => r[c])); }
    }
    for (const i of all('SELECT id, name FROM institutions')) if (!verify(i.id).ok) throw new Fail(400, `The duty account of ${i.name} fails its check, so nothing was loaded.`);
    return count;
  });
}
