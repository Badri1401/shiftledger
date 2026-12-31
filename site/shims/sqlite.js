// better-sqlite3's interface over sql.js, which is SQLite itself compiled for the browser. Same SQL, same triggers.
import initSqlJs from 'sql.js';
const SQL = await initSqlJs({ locateFile: () => new URL('sqlite.wasm', import.meta.url).href });
const fit = (a) => a.map((v) => v ?? null);
export default class Database {
  name = ':memory:'; inTransaction = false; #db = new SQL.Database();
  pragma(s) { this.#db.run('PRAGMA ' + s); }
  exec(s) { this.#db.exec(s); }
  prepare(sql) {
    const db = this.#db, s = db.prepare(sql);
    const all = (...a) => { const out = []; try { s.bind(fit(a)); while (s.step()) out.push(s.getAsObject()); } finally { s.reset(); } return out; };
    return { all, get: (...a) => all(...a)[0], run: (...a) => { try { s.bind(fit(a)); s.step(); } finally { s.reset(); } return { changes: db.getRowsModified(), lastInsertRowid: db.exec('SELECT last_insert_rowid()')[0].values[0][0] }; } };
  }
  transaction(fn) { return { immediate: () => { this.#db.run('BEGIN IMMEDIATE'); this.inTransaction = true; try { const r = fn(); this.#db.run('COMMIT'); return r; } catch (e) { try { this.#db.run('ROLLBACK'); } catch {} throw e; } finally { this.inTransaction = false; } } }; }
}
