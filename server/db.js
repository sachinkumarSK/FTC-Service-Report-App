// Local SQLite databases for the PC server and the tests.
// Exposes the same interface as Cloudflare D1 so api/app.js runs unchanged on both.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(__dirname, '..');

/** Opens (or creates) a database file and applies each .sql file in `migrationsDir` once. */
export function openSqlite(file, migrationsDir = path.join(ROOT, 'migrations')) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  if (migrationsDir) applyMigrations(sqlite, migrationsDir);
  return sqlite;
}

/** same bookkeeping table as Cloudflare D1 / wrangler */
export function applyMigrations(sqlite, dir) {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`);
  const done = new Set(sqlite.prepare('SELECT name FROM d1_migrations').all().map((r) => r.name));
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    sqlite.transaction(() => {
      sqlite.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
      sqlite.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(f);
    })();
  }
}

/**
 * Another app's database (the Quotation app's or the DC app's), READ ONLY: "query_only" makes SQLite
 * refuse every change. (Not the readonly open mode: that fails on a WAL file another program is writing.)
 */
export function openReadOnly(file, what) {
  if (!fs.existsSync(file)) throw new Error(`${what} not found: ${file}`);
  const sqlite = new Database(file, { fileMustExist: true });
  sqlite.pragma('query_only = ON');
  return sqlite;
}

// ---------------------------------------------------------------- D1-compatible adapter
const clean = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export function d1(sqlite) {
  const cache = new Map();
  const prep = (sql) => {
    let st = cache.get(sql);
    if (!st) cache.set(sql, (st = sqlite.prepare(sql)));
    return st;
  };
  class Stmt {
    constructor(sql, params = []) {
      this.sql = sql;
      this.params = params;
    }
    bind(...params) {
      return new Stmt(this.sql, params.map(clean));
    }
    exec() {
      const st = prep(this.sql);
      if (st.reader) return { results: st.all(...this.params), success: true, meta: { changes: 0, last_row_id: 0 } };
      const info = st.run(...this.params);
      return { results: [], success: true, meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } };
    }
    async all() {
      return this.exec();
    }
    async run() {
      return this.exec();
    }
    async first(col) {
      const row = prep(this.sql).get(...this.params);
      if (!row) return null;
      return col ? row[col] : row;
    }
  }
  return {
    prepare: (sql) => new Stmt(sql),
    batch: async (stmts) => sqlite.transaction(() => stmts.map((st) => st.exec()))(),
    exec: async (sql) => sqlite.exec(sql),
  };
}
