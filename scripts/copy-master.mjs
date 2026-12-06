// Makes this PC's DUPLICATE of the Quotation app's database: data/quotation.db (read only for this app).
//   npm run copy-master              from data/quotation-export.sql (made by --live), else the Quotation app's local backup
//   npm run copy-master -- --live    first downloads a fresh export of the live database from Cloudflare
//                                    (wrangler d1 export: reads only), then makes the duplicate from it
//   npm run copy-master -- <file>    from a Quotation database file (.db) or export (.sql)
// On Cloudflare there is no duplicate: the app reads the Quotation app's own database.
// Stop the local servers (npm run local) first: the old duplicate is replaced.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { ROOT } from '../server/db.js';

const DATA = path.join(ROOT, 'data');
const EXPORT = path.join(DATA, 'quotation-export.sql');
const TARGET = path.resolve(ROOT, process.env.MASTER_DB || 'data/quotation.db');
fs.mkdirSync(DATA, { recursive: true });

const arg = process.argv[2];
if (arg === '--live') {
  console.log('\n  Downloading a copy of the live Quotation database (read only)...');
  execSync(`npx wrangler d1 export fluidtec-quotation --remote --output "${EXPORT}"`, { cwd: ROOT, stdio: 'inherit' });
}
const SOURCES = [EXPORT, path.resolve(ROOT, '../Quotation_App/data/cloudflare-backup.sql'), path.resolve(ROOT, '../Quotation_App/data/live.db')];
const source = arg && arg !== '--live' ? path.resolve(process.cwd(), arg) : SOURCES.find((f) => fs.existsSync(f));
if (!source || !fs.existsSync(source)) {
  console.error('\n  No Quotation data found. Run:  npm run copy-master -- --live\n');
  process.exit(1);
}
console.log(`\n  Copying from:  ${source}  (read only)`);

const tmp = TARGET + '.new';
for (const f of [tmp, tmp + '-wal', tmp + '-shm']) fs.rmSync(f, { force: true });
if (/\.sql$/i.test(source)) {
  const db = new Database(tmp);
  db.exec(fs.readFileSync(source, 'utf8'));
  db.close();
} else {
  const from = new Database(source, { readonly: true, fileMustExist: true });
  await from.backup(tmp);
  from.close();
}
const db = new Database(tmp);
for (const t of ['customers', 'addresses', 'contacts', 'products', 'quotes', 'quote_items'])
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)) {
    console.error(`\n  ${source} is not a Quotation app database (no "${t}" table)\n`);
    process.exit(1);
  }
const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
const info = `${count('customers')} customers, ${count('products')} products, ${count('quotes')} quotations`;
db.pragma('journal_mode = WAL'); // the local Quotation test server writes to it while this app reads it
db.close();

if (fs.existsSync(TARGET)) {
  try {
    fs.copyFileSync(TARGET, path.join(path.dirname(TARGET), 'quotation.previous.db'));
    for (const f of [TARGET, TARGET + '-wal', TARGET + '-shm']) fs.rmSync(f, { force: true });
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    console.error(`\n  Could not replace ${TARGET} (${e.code || e.message}). Stop the local servers first.\n`);
    process.exit(1);
  }
}
fs.renameSync(tmp, TARGET);
for (const f of [tmp + '-wal', tmp + '-shm']) fs.rmSync(f, { force: true });
console.log(`  Duplicate:     ${TARGET}\n                 ${info}\n`);
