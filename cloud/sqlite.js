// better-sqlite3's interface over a Durable Object's own SQLite. Same SQL, same locks.
const fit = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? +v : v));
export default class Database {
  name = ':memory:'; inTransaction = false; // no files here, so the daily file copy stays off
  get ctx() { return globalThis.__shiftledger; } // looked up every time: Cloudflare puts a quiet database to sleep and wakes it with a new connection
  #rows(q, a) { const c = this.ctx.storage.sql.exec(q, ...fit(a)), out = c.toArray(); globalThis.__rows += c.rowsRead; return out; }
  pragma() {} // Cloudflare looks after these settings, and keeps foreign keys on
  exec(s) { this.ctx.storage.sql.exec(s); }
  prepare(q) { return { all: (...a) => this.#rows(q, a), get: (...a) => this.#rows(q, a)[0], run: (...a) => { this.#rows(q, a); return this.ctx.storage.sql.exec('SELECT changes() changes, last_insert_rowid() lastInsertRowid').one(); } }; }
  transaction(fn) { return { immediate: () => { this.inTransaction = true; try { return this.ctx.storage.transactionSync(fn); } finally { this.inTransaction = false; } } }; }
}
