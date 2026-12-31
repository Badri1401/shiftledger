import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { migrations, migrate } from '../server/migrations.js';

// One line per released change. If this fails, you edited an old change: undo that and add a new one with the next number.
// For a new change, add its line here. `node test/migrations.test.js` prints the code it expects.
const RELEASED = ['1:c3751edc570310bc', '2:3ff30b8d06fcdad3', '3:b75c81d613d38792'];
const code = (m) => `${m.id}:${createHash('sha256').update(m.sql || String(m.run)).digest('hex').slice(0, 16)}`;

test('released database changes are never edited, and numbers go up by one', () => {
  assert.deepEqual(migrations.map(code), RELEASED); assert.deepEqual(migrations.map((m) => m.id), migrations.map((_, i) => i + 1));
});
test('changes run once, and a failing one leaves nothing behind', () => {
  const db = new Database(':memory:'); migrate(db); migrate(db); assert.equal(db.prepare('SELECT COUNT(*) c FROM schema_migrations').get().c, migrations.length);
  const bad = { id: migrations.length + 1, name: 'broken', sql: 'CREATE TABLE half_done(x); CREATE TABLE users(x);' }; migrations.push(bad);
  try { assert.throws(() => migrate(db), /already exists/); } finally { migrations.pop(); }
  assert.equal(db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE name='half_done'").get().c, 0); assert.equal(db.prepare('SELECT COUNT(*) c FROM schema_migrations').get().c, migrations.length);
});
