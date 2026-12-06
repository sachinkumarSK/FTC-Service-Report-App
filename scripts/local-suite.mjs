// Local test of the three apps together, on TEST COPIES of the data (nothing online is touched):
//   npm run local            start them
//   npm run local -- --build rebuild the three web apps first (after code changes)
//
//   Service reports  http://localhost:3200   data/service.db, reads data/quotation.db
//   Quotation app    http://localhost:3201   runs on data/quotation.db: the SAME duplicate the service app reads,
//                                            just as on Cloudflare both use the Quotation app's one database
//   DC app           http://localhost:3202   data/test-dc/ (its own test challans + its copy of the customer list)
//
// The Quotation and DC apps' own data folders (../Quotation_App/data, ../Deliver_Challan_Generation/data) are not used.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/db.js';

const QUOTE = path.resolve(ROOT, '../Quotation_App');
const DC = path.resolve(ROOT, '../Deliver_Challan_Generation');
const DATA = path.join(ROOT, 'data');
const TEST_DC = path.join(DATA, 'test-dc');
const PORTS = { service: 3200, quote: 3201, dc: 3202 };
const build = process.argv.includes('--build');

for (const [name, dir] of [['Quotation app', QUOTE], ['DC app', DC]])
  if (!fs.existsSync(path.join(dir, 'server', 'index.js'))) {
    console.error(`\n  ${name} not found at ${dir}\n`);
    process.exit(1);
  }
if (!fs.existsSync(path.join(DATA, 'quotation.db'))) {
  console.error('\n  No local duplicate of the Quotation database yet. Run:  npm run copy-master -- --live\n');
  process.exit(1);
}

const run = (cmd, args, cwd, env = {}) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (r.status !== 0) process.exit(r.status || 1);
};
for (const dir of [ROOT, QUOTE, DC])
  if (build || !fs.existsSync(path.join(dir, 'dist', 'index.html'))) {
    console.log(`\n  Building ${path.basename(dir)}...`);
    run('npx', ['vite', 'build', '--logLevel', 'warn'], dir);
  }

// the DC app's own copy of the customer list, made from the same duplicate (as "npm run cf:copy-master" does online)
fs.mkdirSync(TEST_DC, { recursive: true });
if (!fs.existsSync(path.join(TEST_DC, 'master.db'))) {
  console.log('\n  Making the DC app\'s test copy of the customer list...');
  run('node', ['scripts/copy-master.mjs', `"${path.join(DATA, 'quotation.db')}"`], DC, { MASTER_DB: path.join(TEST_DC, 'master.db') });
}

const children = [];
function start(tag, cwd, env, colour) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd, env: { ...process.env, ...env } });
  const prefix = `\x1b[${colour}m[${tag}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) out.write(prefix + l + '\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    console.log(`${prefix}stopped (${code})`);
    stopAll();
  });
  children.push(child);
}
let stopping = false;
function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

const dcDb = path.join(TEST_DC, 'dc.db');
start('quote', QUOTE, { PORT: PORTS.quote, DATA_DIR: DATA, DC_DB: dcDb, SR_DB: path.join(DATA, 'service.db') }, '35');
start('dc', DC, { PORT: PORTS.dc, DATA_DIR: TEST_DC, MASTER_DB: path.join(TEST_DC, 'master.db'), QUOTE_APP_URL: `http://localhost:${PORTS.quote}` }, '33');
// the service app reads the DC test database: wait until the DC app has made it
const t0 = Date.now();
while (!fs.existsSync(dcDb) && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 200));
start('service', ROOT, { PORT: PORTS.service, DC_DB: dcDb, QUOTE_APP_URL: `http://localhost:${PORTS.quote}`, DC_APP_URL: `http://localhost:${PORTS.dc}` }, '36');

setTimeout(() => {
  console.log(`\n  ─────────────────────────────────────────────────────────────
  Open the service report app:  http://localhost:${PORTS.service}
  (Quotation app: http://localhost:${PORTS.quote}   DC app: http://localhost:${PORTS.dc})
  All on test copies of the data. Ctrl+C stops all three.
  ─────────────────────────────────────────────────────────────\n`);
}, 2500);
