// Runs a .sql file on this PC's service database (data/service.db), e.g. the Excel import.
//   node scripts/load-sql.mjs data/excel-import.sql
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, openSqlite } from '../server/db.js';

const file = path.resolve(process.cwd(), process.argv[2] || '');
if (!fs.existsSync(file)) {
  console.error(`\n  Not found: ${file}\n`);
  process.exit(1);
}
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const db = openSqlite(path.join(DATA_DIR, 'service.db'));
db.transaction(() => db.exec(fs.readFileSync(file, 'utf8')))();
const n = db.prepare('SELECT COUNT(*) AS n, SUM(source = ?) AS x FROM reports').get('excel');
console.log(`\n  Loaded ${path.basename(file)} into ${path.join(DATA_DIR, 'service.db')}\n  ${n.n} reports (${n.x || 0} from the Excel sheet)\n`);
db.close();
