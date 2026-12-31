import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from './migrations.js';

const file = process.env.DB_PATH || path.resolve('data/shiftledger.db');
if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
export const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

migrate(db);

const cache = new Map();
const st = (sql) => { if (!cache.has(sql)) cache.set(sql, db.prepare(sql)); return cache.get(sql); };
export const get = (sql, ...a) => st(sql).get(...a);
export const all = (sql, ...a) => st(sql).all(...a);
export const run = (sql, ...a) => st(sql).run(...a);
export const tx = (fn) => (db.inTransaction ? fn() : db.transaction(fn).immediate());
export class Fail extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
