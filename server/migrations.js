// Every change to the database, in order. Each runs once, by itself, when a new version starts.
// Never edit one that has been released: add the next number. test/migrations.test.js checks this.
export const migrations = [
  { id: 1, name: 'first tables and locks', sql: `
CREATE TABLE IF NOT EXISTS institutions(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, tz TEXT NOT NULL, lead_min INTEGER NOT NULL DEFAULT 120, cancel_min INTEGER NOT NULL DEFAULT 240, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT NOT NULL, pass TEXT NOT NULL,
  institution_id INTEGER REFERENCES institutions(id), role TEXT NOT NULL DEFAULT 'doctor' CHECK(role IN('doctor','admin')),
  member TEXT NOT NULL DEFAULT 'none' CHECK(member IN('none','pending','active','deactivated')), prefs TEXT, created_at INTEGER NOT NULL, joined_at INTEGER);
CREATE TABLE IF NOT EXISTS resets(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_log(id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL REFERENCES institutions(id), at INTEGER NOT NULL, actor_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS slots(id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL REFERENCES institutions(id), kind TEXT NOT NULL CHECK(kind IN('day','night')), start_min INTEGER NOT NULL, end_min INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS duties(id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL REFERENCES institutions(id), type TEXT NOT NULL CHECK(type IN('need','offer')),
  creator_id INTEGER NOT NULL REFERENCES users(id), acceptor_id INTEGER REFERENCES users(id), kind TEXT NOT NULL, date TEXT NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, minutes INTEGER NOT NULL,
  start_at INTEGER NOT NULL, end_at INTEGER NOT NULL, cancel_min INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','awaiting','pending','cancelled','expired','completed')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS duties_live ON duties(institution_id, status, start_at);
CREATE TABLE IF NOT EXISTS duty_events(id INTEGER PRIMARY KEY, duty_id INTEGER NOT NULL REFERENCES duties(id), at INTEGER NOT NULL, actor_id INTEGER, action TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ledger(seq INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, duty_id INTEGER NOT NULL REFERENCES duties(id), performer_id INTEGER NOT NULL REFERENCES users(id), covered_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL, minutes INTEGER NOT NULL, date TEXT NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, reverses INTEGER UNIQUE REFERENCES ledger(seq), posted_at INTEGER NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_once ON ledger(duty_id) WHERE reverses IS NULL;
CREATE TABLE IF NOT EXISTS reversals(id INTEGER PRIMARY KEY, seq INTEGER NOT NULL REFERENCES ledger(seq), by_id INTEGER NOT NULL, to_id INTEGER NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN('waiting','approved','declined')), created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS reversal_live ON reversals(seq) WHERE status='waiting';
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), type TEXT NOT NULL, priority TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, link TEXT NOT NULL, in_app INTEGER NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER);
CREATE INDEX IF NOT EXISTS notif_user ON notifications(user_id, id);
CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY, notification_id INTEGER NOT NULL REFERENCES notifications(id), channel TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, error TEXT);
CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), sub TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reminders(id INTEGER PRIMARY KEY, duty_id INTEGER NOT NULL REFERENCES duties(id), user_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN('day','hour')), fire_at INTEGER NOT NULL, done TEXT, UNIQUE(duty_id, kind));

-- Integrity rules live in the database, so no screen, route or admin can get round them.
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'ledger entries are permanent'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'ledger entries are permanent'); END;
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON duty_events BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON duty_events BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER IF NOT EXISTS admin_log_no_update BEFORE UPDATE ON admin_log BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER IF NOT EXISTS admin_log_no_delete BEFORE DELETE ON admin_log BEGIN SELECT RAISE(ABORT,'history is permanent'); END;
CREATE TRIGGER IF NOT EXISTS duties_no_delete BEFORE DELETE ON duties BEGIN SELECT RAISE(ABORT,'duties cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS duties_terms BEFORE UPDATE ON duties WHEN NEW.institution_id<>OLD.institution_id OR NEW.type<>OLD.type OR NEW.creator_id<>OLD.creator_id OR NEW.kind<>OLD.kind OR NEW.date<>OLD.date OR NEW.start_min<>OLD.start_min OR NEW.end_min<>OLD.end_min
  OR NEW.minutes<>OLD.minutes OR NEW.start_at<>OLD.start_at OR NEW.end_at<>OLD.end_at OR NEW.cancel_min<>OLD.cancel_min OR (OLD.status='pending' AND NEW.acceptor_id IS NOT OLD.acceptor_id)
  BEGIN SELECT RAISE(ABORT,'duty terms are locked'); END;
CREATE TRIGGER IF NOT EXISTS duties_flow BEFORE UPDATE ON duties WHEN NOT(
  (OLD.status='open' AND NEW.status IN('awaiting','cancelled','expired')) OR (OLD.status='awaiting' AND NEW.status IN('open','pending','cancelled','expired'))
  OR (OLD.status='pending' AND NEW.status='completed' AND NEW.updated_at>=OLD.end_at) OR (OLD.status='pending' AND NEW.status='cancelled' AND NEW.updated_at<=OLD.start_at-OLD.cancel_min*60000))
  BEGIN SELECT RAISE(ABORT,'that change is not allowed for this duty'); END;
` },
  { id: 2, name: 'joining date', run: (db) => { if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'joined_at')) db.exec('ALTER TABLE users ADD COLUMN joined_at INTEGER'); } },
  // Without these, opening one page re-reads the whole history.
  { id: 3, name: 'indexes', sql: `
CREATE INDEX IF NOT EXISTS duties_due ON duties(status, start_at);
CREATE INDEX IF NOT EXISTS duties_creator ON duties(creator_id, status);
CREATE INDEX IF NOT EXISTS duties_acceptor ON duties(acceptor_id, status);
CREATE INDEX IF NOT EXISTS duties_start ON duties(institution_id, start_at);
CREATE INDEX IF NOT EXISTS events_duty ON duty_events(duty_id, id);
CREATE INDEX IF NOT EXISTS ledger_inst ON ledger(institution_id, seq);
CREATE INDEX IF NOT EXISTS ledger_performer ON ledger(performer_id);
CREATE INDEX IF NOT EXISTS ledger_covered ON ledger(covered_id);
CREATE INDEX IF NOT EXISTS ledger_duty ON ledger(duty_id);
CREATE INDEX IF NOT EXISTS ledger_reverses ON ledger(reverses) WHERE reverses IS NOT NULL;
CREATE INDEX IF NOT EXISTS reversals_seq ON reversals(seq, id);
CREATE INDEX IF NOT EXISTS reversals_to ON reversals(to_id, status);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders(fire_at) WHERE done IS NULL;
CREATE INDEX IF NOT EXISTS reminders_duty ON reminders(duty_id);
CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(next_at) WHERE status='queued';
CREATE INDEX IF NOT EXISTS users_inst ON users(institution_id, member);
CREATE INDEX IF NOT EXISTS slots_inst ON slots(institution_id);
CREATE INDEX IF NOT EXISTS log_inst ON admin_log(institution_id, id);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
` },
];

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(id INTEGER PRIMARY KEY, name TEXT NOT NULL, at INTEGER NOT NULL)');
  const done = new Set(db.prepare('SELECT id FROM schema_migrations').all().map((r) => r.id));
  for (const m of migrations) if (!done.has(m.id)) db.transaction(() => { m.sql ? db.exec(m.sql) : m.run(db); db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(m.id, m.name, Date.now()); }).immediate(); // all of it, or none
}
