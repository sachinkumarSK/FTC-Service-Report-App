// Runs the service report app on a PC (Node.js + local SQLite files), for local testing or an office PC.
// The same API runs on Cloudflare (worker/index.js) - see README.
//   data/service.db     the service reports (created on first start)
//   data/quotation.db   a DUPLICATE of the Quotation app's database (npm run copy-master), read only.
//                       On Cloudflare the app reads the Quotation app's own database instead.
//   DC_DB (optional)    a DC app database, read only: shows the challans made from each report
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { WEB_HEADERS } from '../api/headers.js';
import { createApp } from '../api/app.js';
import { ROOT, openSqlite, openReadOnly, d1 } from './db.js';

// server/.env (optional): PORT, APP_PASSWORD, DATA_DIR, MASTER_DB, DC_DB, QUOTE_APP_URL, DC_APP_URL
try {
  process.loadEnvFile(path.join(ROOT, 'server', '.env'));
} catch {
  /* no .env file - that's fine */
}

const PORT = Number(process.env.PORT) || 3200; // Quotation office server: 3000, DC: 3100
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const MASTER_DB = path.resolve(ROOT, process.env.MASTER_DB || 'data/quotation.db');
const DC_DB = process.env.DC_DB ? path.resolve(ROOT, process.env.DC_DB) : '';

let QDB;
let masterInfo = '';
try {
  const q = openReadOnly(MASTER_DB, 'Customer list (duplicate of the Quotation database)');
  QDB = d1(q);
  const n = (t) => q.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  masterInfo = `${n('customers')} customers, ${n('products')} products, ${n('quotes')} quotations`;
} catch (e) {
  console.error(`\n  ${e.message}\n  Make the local duplicate first:  npm run copy-master\n`);
  process.exit(1);
}
let DCDB;
if (DC_DB) {
  try {
    DCDB = d1(openReadOnly(DC_DB, 'DC database'));
  } catch (e) {
    console.error(`  (${e.message} - challans made from reports will not be shown)`);
  }
}
const DB = d1(openSqlite(path.join(DATA_DIR, 'service.db')));

const app = createApp();
const env = { ...process.env, DB, QDB, ...(DCDB ? { DCDB } : {}) };

const DIST = path.join(ROOT, 'dist');
const distRel = path.relative(process.cwd(), DIST) || '.';
if (fs.existsSync(DIST)) {
  app.use('*', async (c, next) => {
    await next();
    if (!c.req.path.startsWith('/api/')) for (const [k, v] of Object.entries(WEB_HEADERS)) c.header(k, v);
  });
  app.use('*', serveStatic({ root: distRel }));
  app.get('*', serveStatic({ path: path.join(distRel, 'index.html') }));
}

const server = serve({ fetch: (req) => app.fetch(req, env), port: PORT, hostname: '0.0.0.0' }, () => {
  console.log(`\n  Fluidtec Service Report server is running`);
  console.log(`  On this PC:      http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces()))
    for (const ni of list || []) if (ni.family === 'IPv4' && !ni.internal) console.log(`  On the network:  http://${ni.address}:${PORT}`);
  console.log(`  Reports:         ${path.join(DATA_DIR, 'service.db')}`);
  console.log(`  Customers from:  ${MASTER_DB} (read only)\n                   ${masterInfo}`);
  console.log(`  Challans from:   ${DCDB ? DC_DB + ' (read only)' : 'not linked (set DC_DB in server/.env)'}`);
  console.log(`  Make quotation:  ${env.QUOTE_APP_URL || 'https://quote.fluidteccontrols.com'}   Make DC: ${env.DC_APP_URL || 'https://dc.fluidteccontrols.com'}`);
  if (!fs.existsSync(DIST)) console.log('\n  (web app not built yet - run "npm run build")');
  console.log(`  Login password:  ${env.APP_PASSWORD ? 'on' : 'off (set APP_PASSWORD in server/.env to require one)'}\n`);
});
server.on('error', (err) => {
  console.error(`\n  Could not start the server on port ${PORT}: ${err.message}\n`);
  process.exit(1);
});
