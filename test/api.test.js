// Runs the real API on temporary databases. Run: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApp, csvCell } from '../api/app.js';
import { openSqlite, openReadOnly, d1, ROOT } from '../server/db.js';
import { quoteLink, dcLink, reportForLink } from '../src/lib/links.js';
import { staffName, nameKey, cleanAssistants, formatSrNo } from '../src/lib/sr.js';
import { validateReport } from '../src/lib/validate.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ftc-sr-'));
let app;
let env;
let qfile;

// a small Quotation-app database (same tables and columns the app reads)
function makeQuotationDb(file) {
  const q = new Database(file);
  q.exec(`
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, phone TEXT DEFAULT '', email TEXT DEFAULT '', notes TEXT DEFAULT '');
    CREATE TABLE addresses (id INTEGER PRIMARY KEY, customer_id INTEGER, label TEXT DEFAULT '', address TEXT DEFAULT '', gstin TEXT DEFAULT '', sort INTEGER DEFAULT 0);
    CREATE TABLE contacts (id INTEGER PRIMARY KEY, customer_id INTEGER, name TEXT, designation TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '', sort INTEGER DEFAULT 0, address_id INTEGER);
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, description TEXT DEFAULT '', code_type TEXT DEFAULT 'HSN', code TEXT DEFAULT '', unit TEXT DEFAULT 'No', rate REAL DEFAULT 0, kind TEXT DEFAULT 'product', updated_at TEXT DEFAULT '');
    CREATE TABLE quotes (id INTEGER PRIMARY KEY, quote_no TEXT, quote_date TEXT, customer_id INTEGER, customer_name TEXT, subject TEXT DEFAULT '', reference TEXT DEFAULT '', grand_total REAL DEFAULT 0, status TEXT DEFAULT '');
    CREATE TABLE quote_items (id INTEGER PRIMARY KEY, quote_id INTEGER, product_id INTEGER, rate REAL);
    INSERT INTO customers (id, name) VALUES (18, 'DEVI POLYMERS PVT LTD'), (40, 'WHEELS INDIA LIMITED');
    INSERT INTO addresses (id, customer_id, label, address) VALUES (1, 18, 'Unit -C', 'Ekkatuthangal'), (2, 18, 'Unit -B', 'Guindy'), (9, 40, '', 'Padi');
    INSERT INTO contacts (id, customer_id, name, designation, address_id) VALUES (1, 18, 'Mr. Shanmugam', 'Maintenance', 2);
    INSERT INTO products (id, name, description, code) VALUES (7, 'Vane pump T6C', 'Single vane pump T6C-B10', '8413');
    INSERT INTO quotes (id, quote_no, quote_date, customer_id, customer_name, reference) VALUES (5, 'Q-FTC-1 / 26-27', '2026-11-27', 18, 'DEVI POLYMERS PVT LTD', 'Service Report FTC/SR/001/26-27 dt 27-Nov-2026');
  `);
  q.close();
}

before(() => {
  qfile = path.join(tmp, 'quotation.db');
  makeQuotationDb(qfile);
  const dcfile = path.join(tmp, 'dc.db');
  const dc = new Database(dcfile);
  dc.exec(`CREATE TABLE challans (id INTEGER PRIMARY KEY, dc_no TEXT, dc_date TEXT, dc_type TEXT, status TEXT, customer_name TEXT, notes TEXT);
    INSERT INTO challans VALUES (3, 'FTC/DC/009/26-27', '2026-11-28', 'returnable', 'open', 'DEVI POLYMERS PVT LTD', 'Service Report FTC/SR/001/26-27 dt 27-Nov-2026 - 400T PRESS');`);
  dc.close();
  env = { DB: d1(openSqlite(path.join(tmp, 'service.db'))), QDB: d1(openReadOnly(qfile, 'q')), DCDB: d1(openReadOnly(dcfile, 'dc')) };
  app = createApp();
});

const call = async (method, p, body) => {
  const res = await app.fetch(
    new Request('http://local/api' + p, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }),
    env
  );
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
};

const base = {
  service_date: '2026-11-27',
  service_person: 'Mr.  Selvam',
  assistants: ['ajay', 'AJAY', '', 'selvam', 'Vikas'],
  customer_id: 18,
  customer_name: 'Devi Polymers Pvt Ltd',
  address_id: 2,
  incharge_name: 'Mr. Shanmugam',
  machine: '400t  press',
  work_done: 'Cylinder leak arrested',
};

test('names: staff tidied, assistants without repeats or the service person', () => {
  assert.equal(staffName('  mr.  amit '), 'AMIT');
  assert.equal(nameKey('Mr. Baskar'), nameKey('BASKAR'));
  assert.deepEqual(cleanAssistants(['ajay', 'AJAY', 'nil', '', 'Selvam', 'vikas'], 'MR. SELVAM'), ['AJAY', 'VIKAS']);
  assert.equal(formatSrNo('FTC/SR/', 7, '26-27', 3), 'FTC/SR/007/26-27');
});

test('checks: service person, customer and work are needed; pending needs what is pending', () => {
  const fields = (r) => validateReport(r).map((p) => p.field);
  assert.deepEqual(fields({ service_date: '2026-11-27' }), ['service_person', 'customer_name', 'work_done']);
  assert.ok(fields({ ...base, status: 'pending' }).includes('pending_work'));
  assert.deepEqual(fields({ ...base, complaint: 'x', work_done: '' }), []);
});

test('save: numbered per financial year, names tidied, customer and plant checked', async () => {
  const a = await call('POST', '/reports', base);
  assert.equal(a.status, 200);
  assert.equal(a.data.sr_no, 'FTC/SR/001/26-27');
  assert.equal(a.data.service_person, 'SELVAM');
  assert.deepEqual(a.data.assistants, ['AJAY', 'VIKAS']);
  assert.equal(a.data.machine, '400T PRESS');
  assert.equal(a.data.customer_id, 18);
  assert.equal(a.data.address_id, 2);
  assert.equal(a.data.day, 'FRI');

  const b = await call('POST', '/reports', { ...base, service_date: '2026-03-31' }); // the year before
  assert.equal(b.data.sr_no, 'FTC/SR/001/25-26');
  const c = await call('POST', '/reports', base);
  assert.equal(c.data.sr_no, 'FTC/SR/002/26-27');

  // an id that now means another company, or a plant of another customer: not kept
  const d = await call('POST', '/reports', { ...base, customer_id: 40, address_id: 9 });
  assert.equal(d.data.customer_id, null);
  assert.equal(d.data.address_id, null);
  const e = await call('POST', '/reports', { ...base, address_id: 9 });
  assert.equal(e.data.customer_id, 18);
  assert.equal(e.data.address_id, null);
  // edit keeps the number
  const f = await call('PUT', `/reports/${a.data.id}`, { ...base, service_date: '2026-11-28', status: 'pending', pending_work: 'PLC work' });
  assert.equal(f.data.sr_no, 'FTC/SR/001/26-27');
  assert.equal(f.data.status, 'pending');
  assert.deepEqual(f.data.events.map((x) => x.kind), ['created', 'edited']);
  // a problem is refused with the field
  const bad = await call('POST', '/reports', { ...base, service_person: '' });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.field, 'service_person');
});

test('dropdowns: names typed on reports are offered next time', async () => {
  await call('POST', '/reports', { ...base, customer_id: null, customer_name: 'SRKF PMM', address_id: null, address_label: 'Pammal', service_person: 'Newman', assistants: ['Raju'], machine: 'Powerpack', incharge_name: 'Mr. Kumar', work_type: 'Hose fitting' });
  const lists = (await call('GET', '/lists')).data;
  const staff = Object.fromEntries(lists.staff.map((p) => [p.name, p]));
  assert.equal(staff.NEWMAN.lead, 1);
  assert.equal(staff.RAJU.assist, 1);
  assert.ok(lists.workTypes.includes('Hose fitting'));
  assert.ok(lists.machines.some((m) => m.name === 'POWERPACK'));

  // a typed customer is in the customer list, with its plant; machines and people at a customer
  const customers = (await call('GET', '/customers')).data;
  const typed = customers.find((c) => c.name === 'SRKF PMM');
  assert.equal(typed.typed, true);
  assert.equal(typed.addresses[0].label, 'Pammal');
  const devi = customers.find((c) => c.id === 18);
  assert.equal(devi.contacts[0].name, 'Mr. Shanmugam');
  assert.ok(devi.sr_count >= 4);
  const at = (await call('GET', '/customer-lists?id=18&name=DEVI%20POLYMERS%20PVT%20LTD')).data;
  assert.equal(at.machines[0].name, '400T PRESS');
  assert.equal(at.incharges[0].name, 'Mr. Shanmugam');
  const last = (await call('GET', '/reports/last?name=SRKF%20PMM')).data;
  assert.equal(last.machine, 'POWERPACK');
});

test('staff list: add, hide, and rename a misspelling on every report', async () => {
  await call('POST', '/picklist', { kind: 'staff', name: 'paneer' });
  await call('POST', '/reports', { ...base, assistants: ['Paneer'] });
  let list = (await call('GET', '/picklist?kind=staff')).data;
  assert.ok(list.list.some((p) => p.name === 'PANEER'));
  const r = await call('POST', '/picklist/rename', { from: 'PANEER', to: 'Panneer' });
  assert.equal(r.data.changed, 1);
  list = (await call('GET', '/picklist?kind=staff')).data;
  assert.ok(!list.list.some((p) => p.name === 'PANEER'));
  assert.ok(list.list.some((p) => p.name === 'PANNEER'));
  await call('POST', '/picklist', { kind: 'staff', name: 'PANNEER', hidden: true });
  list = (await call('GET', '/picklist?kind=staff')).data;
  assert.ok(!list.list.some((p) => p.name === 'PANNEER'));
  assert.deepEqual(list.hidden, ['PANNEER']);
});

test('list, search and summary', async () => {
  const all = (await call('GET', '/reports?q=')).data;
  assert.ok(all.length >= 6);
  assert.ok((await call('GET', '/reports?q=srkf%20powerpack')).data.every((r) => r.customer_name === 'SRKF PMM'));
  assert.ok((await call('GET', '/reports?staff=newman')).data.length === 1);
  assert.equal((await call('GET', '/reports?filter=pending')).data.length, 1);
  const sum = (await call('GET', '/reports/summary')).data;
  assert.equal(sum.pending, 1);
  assert.equal((await call('GET', '/reports/next-number?date=2026-12-01')).data.sr_no, 'FTC/SR/007/26-27');
});

test('quotations and challans made from a report are found by its number', async () => {
  const first = (await call('GET', '/reports?q=FTC/SR/001/26-27')).data[0];
  const links = (await call('GET', `/reports/${first.id}/links`)).data;
  assert.deepEqual(links.quotes.map((q) => q.quote_no), ['Q-FTC-1 / 26-27']);
  assert.deepEqual(links.dcs.map((d) => d.dc_no), ['FTC/DC/009/26-27']);
  const started = await call('POST', `/reports/${first.id}/started`, { what: 'dc', kind: 'returnable' });
  assert.equal(started.status, 200);
  const again = (await call('GET', `/reports/${first.id}`)).data;
  assert.equal(again.events.at(-1).text, 'Delivery challan started (Returnable)');
});

test('the Quotation database is never changed', async () => {
  await assert.rejects(env.QDB.prepare("INSERT INTO customers (name) VALUES ('x')").run(), /readonly|query_only|attempt to write/i);
  const q = new Database(qfile, { readonly: true });
  assert.equal(q.prepare('SELECT COUNT(*) AS n FROM customers').get().n, 2);
  assert.equal(q.prepare('SELECT COUNT(*) AS n FROM contacts').get().n, 1);
  q.close();
});

test('export: same columns as the Excel sheet; formulas made plain text', async () => {
  const csv = (await call('GET', '/export/reports.csv?from=2026-04-01&to=2026-12-31')).data;
  const [head, row] = csv.replace(/^﻿/, '').split('\r\n');
  assert.ok(head.startsWith('SR NO,DAY NO,SERVICE DATE,DAY,MONTH,SERVICE PERSON,ASSIT 1,ASSIT 2,ASSIT 3,ASSIT 4,CUSTOMER NAME'));
  assert.ok(head.includes('COMPLAINT,CAUSE,SERVICE ATTENDED'));
  assert.ok(row.includes('MR. SELVAM,AJAY,VIKAS,NIL,NIL'));
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('a,b'), '"a,b"');
});

test('security: changes only as JSON, unknown routes, login when Access is set', async () => {
  const res = await app.fetch(new Request('http://local/api/reports', { method: 'POST', body: 'service_date=x' }), env);
  assert.equal(res.status, 415);
  assert.equal((await call('GET', '/nope')).status, 404);
  const locked = await app.fetch(new Request('http://local/api/reports'), { ...env, ACCESS_TEAM_DOMAIN: 'https://x.cloudflareaccess.com', ACCESS_AUD: 'abc' });
  assert.equal(locked.status, 401);
});

// ------------------------------------------------------------------ the links read by the other two apps
const sample = {
  sr_no: 'FTC/SR/012/26-27',
  service_date: '2026-11-27',
  machine: '400T PRESS',
  status: 'pending',
  pending_work: 'Seal kit to be changed',
  customer_id: 18,
  customer_name: 'DEVI POLYMERS PVT LTD',
  address_id: 2,
  address_label: 'Unit -B',
  address_text: 'Guindy',
  incharge_name: 'Mr. Shanmugam',
  materials: [{ product_id: 7, description: 'Vane pump T6C', code_type: 'HSN', code: '8413', qty: 1, unit: 'No' }],
};
const fromLink = (url) => decodeURIComponent(url.split('sr=')[1]);

test('links: the report travels after # (never sent to a server)', () => {
  const q = quoteLink(sample, 'http://localhost:3201/');
  assert.ok(q.startsWith('http://localhost:3201/#/quote/new?sr='));
  const d = dcLink(sample, 'returnable', '');
  assert.ok(d.startsWith('https://dc.fluidteccontrols.com/#/dc/new?type=returnable&sr='));
  assert.deepEqual(JSON.parse(fromLink(q)), reportForLink(sample));
  assert.equal(reportForLink(sample).work, 'Seal kit to be changed');
});

const sibling = (app, file) => path.join(ROOT, '..', app, file);
test('links: the Quotation app reads them', { skip: !fs.existsSync(sibling('Quotation_App', 'src/lib/fromService.js')) }, async () => {
  const { parseServiceLink, serviceRefText } = await import('file://' + sibling('Quotation_App', 'src/lib/fromService.js'));
  const p = parseServiceLink(fromLink(quoteLink(sample)));
  assert.equal(p.srNo, sample.sr_no);
  assert.equal(p.customer.name, sample.customer_name);
  assert.equal(p.customer.addressLabel, 'Unit -B');
  assert.equal(p.customer.contact, 'Mr. Shanmugam');
  assert.deepEqual(p.items.map((i) => [i.product_id, i.description, i.qty]), [[7, 'Vane pump T6C', 1]]);
  // what the Quotation app writes is what this app searches for
  assert.ok(serviceRefText(p.srNo, p.srDate).includes(sample.sr_no));
});
test('links: the DC app reads them', { skip: !fs.existsSync(sibling('Deliver_Challan_Generation', 'src/lib/fromService.js')) }, async () => {
  const { parseServiceLink, serviceNote } = await import('file://' + sibling('Deliver_Challan_Generation', 'src/lib/fromService.js'));
  const p = parseServiceLink(fromLink(dcLink(sample, 'supply')));
  assert.equal(p.srNo, sample.sr_no);
  assert.equal(p.customer.addressId, 2);
  assert.equal(p.items[0].description, 'Vane pump T6C');
  assert.ok(serviceNote(p).includes(sample.sr_no));
});

test('a job over several days stays ONE report: pending until completed, every day counted', async () => {
  const a = (await call('POST', '/reports', { ...base, service_date: '2026-11-20', cause: 'Seal kit damaged', time_in: '09:30', time_out: '17:00', status: 'pending', pending_work: 'Seal kit to fit' })).data;
  assert.equal(a.cause, 'Seal kit damaged');
  assert.equal(a.time_in, '09:30');
  assert.equal(a.last_date, '2026-11-20');
  assert.equal(a.completed_date, '');

  // day 2: still pending (another team)
  let r = await call('POST', `/reports/${a.id}/days`, { date: '2026-11-21', service_person: 'amit', assistants: ['raju'], work_done: 'Seal kit fitted', status: 'pending', pending_work: 'Trial run' });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'pending');
  assert.equal(r.data.pending_work, 'Trial run');
  assert.deepEqual(r.data.days.map((d) => [d.date, d.service_person, d.assistants.join()]), [['2026-11-21', 'AMIT', 'RAJU']]);
  // day 3: completed
  r = await call('POST', `/reports/${a.id}/days`, { date: '2026-11-22', service_person: 'SELVAM', work_done: 'Trial run OK', status: 'done' });
  assert.equal(r.data.status, 'done');
  assert.equal(r.data.pending_work, '');
  assert.equal(r.data.last_date, '2026-11-22');
  assert.equal(r.data.completed_date, '2026-11-22');
  assert.equal(r.data.sr_no, a.sr_no); // still the same report
  assert.deepEqual(r.data.events.map((e) => e.kind), ['created', 'day', 'completed']);

  // checks: a day before the report, no work written
  assert.equal((await call('POST', `/reports/${a.id}/days`, { date: '2026-11-19', service_person: 'X', work_done: 'x' })).data.field, 'date');
  assert.equal((await call('POST', `/reports/${a.id}/days`, { date: '2026-11-23', service_person: 'X', work_done: '' })).data.field, 'work_done');

  // the list shows it once, with its days; the staff on later days are counted
  const list = (await call('GET', '/reports?q=' + encodeURIComponent(a.sr_no))).data;
  assert.equal(list.length, 1);
  assert.equal(list[0].day_count, 3);
  assert.ok((await call('GET', '/reports?staff=RAJU')).data.some((x) => x.id === a.id));
  const staff = Object.fromEntries((await call('GET', '/lists')).data.staff.map((p) => [p.name, p]));
  assert.ok(staff.RAJU.assist >= 2);

  // the period of day 2 only still finds the job (it started before)
  const range = (await call('GET', '/reports/range?from=2026-11-21&to=2026-11-21')).data;
  assert.ok(range.some((x) => x.id === a.id));
  // the export has a row per day
  const csv = (await call('GET', '/export/reports.csv?from=2026-11-20&to=2026-11-22')).data;
  assert.equal(csv.split('\r\n').filter((l) => l.startsWith(a.sr_no)).length, 3);

  // change and remove a later day
  r = await call('PUT', `/reports/${a.id}/days/2`, { date: '2026-11-21', service_person: 'AMIT', assistants: [], work_done: 'Seal kit fitted and tested', status: 'done' });
  assert.equal(r.data.days[0].work_done, 'Seal kit fitted and tested');
  assert.equal(r.data.completed_date, '2026-11-22'); // kept
  r = await call('DELETE', `/reports/${a.id}/days/3`);
  assert.equal(r.data.days.length, 1);
  assert.equal(r.data.last_date, '2026-11-21');
});

test('materials keep their type: spares go on the quotation, tools only on a returnable DC', async () => {
  const r = (await call('POST', '/reports', { ...base, materials: [{ description: 'Seal kit', qty: 2, unit: 'Set', kind: 'spare' }, { description: 'Hand pump', kind: 'tool' }, { description: 'Pump 10 LPM', kind: 'trial' }, { description: 'Oil', kind: 'bogus' }] })).data;
  assert.deepEqual(r.materials.map((m) => m.kind), ['spare', 'tool', 'trial', 'spare']);
  const q = JSON.parse(fromLink(quoteLink(r)));
  assert.deepEqual(q.items.map((i) => i.description), ['Seal kit', 'Pump 10 LPM', 'Oil']); // our tool is not sold
  const d = JSON.parse(fromLink(dcLink(r, 'returnable', '', { items: r.materials.filter((m) => m.kind === 'tool'), return_date: '2026-12-04', purpose: 'Service work at customer site' })));
  assert.deepEqual(d.items.map((i) => i.description), ['Hand pump']);
  assert.equal(d.return_date, '2026-12-04');
  assert.equal(d.purpose, 'Service work at customer site');
});
