// The service report REST API. Runs unchanged on Cloudflare Workers (D1) and on Node (server/index.js,
// local SQLite files through a D1-compatible adapter).
//   env.DB    the service report database (fluidtec-service)
//   env.QDB   the Quotation app's database (fluidtec-quotation): customers, products, quotations. READ ONLY.
//   env.DCDB  the DC app's database (fluidtec-dc), optional, READ ONLY: challans made from a report.
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { loginRequired, issueToken, verifyToken, passwordMatches } from './auth.js';
import { accessConfigured, verifyAccessJwt } from './access.js';
import * as master from './master.js';
import { fyOf } from '../src/lib/calc.js';
import { fmtDate } from '../src/lib/format.js';
import { formatSrNo, staffName, cleanText, cleanAssistants, cleanMaterials, cleanDays, allDays, parseJsonList, nameKey, WORK_TYPES, dayName, monthName, statusOf } from '../src/lib/sr.js';
import { validateReport, validateDay, validateSettings, validDate } from '../src/lib/validate.js';
import { LIVE_QUOTE_APP, LIVE_DC_APP, cleanAppUrl, DC_KINDS } from '../src/lib/links.js';

const s = (v) => (v == null ? '' : String(v).trim());
const fail = (message, status = 400, field) => Object.assign(new Error(message), { status, field });
const check = (problems) => {
  if (problems.length) throw fail(problems[0].message, 400, problems[0].field);
};
async function body(c) {
  let b;
  try {
    b = await c.req.json();
  } catch {
    throw fail('The request is not valid JSON');
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw fail('The request must be a JSON object');
  return b;
}
const idParam = (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) throw fail('Invalid id');
  return id;
};
const rows = async (stmt) => (await stmt.all()).results;
const nowSql = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

// ------------------------------------------------------------------ settings
export const DEFAULT_SETTINGS = {
  numbering: { prefix: 'FTC/SR/', pad: 3, startAt: {} },
  quoteApp: '', // where "Make quotation" opens the Quotation app (empty: QUOTE_APP_URL, else the live app)
  dcApp: '', // where "Make DC" opens the DC app
};
async function getSettings(db) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'sr'").first();
  const saved = row ? JSON.parse(row.value) : {};
  return { ...DEFAULT_SETTINGS, ...saved, numbering: { ...DEFAULT_SETTINGS.numbering, ...(saved.numbering || {}) } };
}
async function fullSettings(env) {
  const [st, letterhead] = await Promise.all([getSettings(env.DB), master.quoteSettings(env.QDB)]);
  return {
    ...st,
    ...letterhead, // company, signature, signatory: printed on the PDFs
    quoteAppUrl: cleanAppUrl(st.quoteApp) || cleanAppUrl(env.QUOTE_APP_URL) || LIVE_QUOTE_APP,
    dcAppUrl: cleanAppUrl(st.dcApp) || cleanAppUrl(env.DC_APP_URL) || LIVE_DC_APP,
    dcLinked: !!env.DCDB,
  };
}

// ------------------------------------------------------------------ numbers
async function nextSeq(db, st, fy) {
  const max = await db.prepare('SELECT MAX(seq) AS m FROM reports WHERE fy = ?').bind(fy).first('m');
  return Math.max(Number(st.numbering.startAt?.[fy]) || 1, (Number(max) || 0) + 1);
}

// ------------------------------------------------------------------ loading
function asReport(r) {
  return {
    ...r,
    assistants: parseJsonList(r.assistants),
    materials: parseJsonList(r.materials),
    days: parseJsonList(r.days),
    day: dayName(r.service_date),
    month: monthName(r.service_date),
  };
}
async function loadReport(db, id) {
  const [r, ev] = await db.batch([
    db.prepare('SELECT * FROM reports WHERE id = ?').bind(id),
    db.prepare('SELECT * FROM report_events WHERE report_id = ? ORDER BY id').bind(id),
  ]);
  if (!r.results[0]) return null;
  return { ...asReport(r.results[0]), events: ev.results };
}
async function mustLoad(db, id) {
  const r = await loadReport(db, id);
  if (!r) throw fail('Service report not found', 404);
  return r;
}
const eventStmt = (db, id, user, kind, text) =>
  db.prepare('INSERT INTO report_events (report_id, user, kind, text) VALUES (?, ?, ?, ?)').bind(id, user || '', kind, text || '');

// ------------------------------------------------------------------ saving
const FIELDS = [
  'service_date', 'service_person', 'assistants', 'customer_id', 'address_id', 'customer_name', 'address_label', 'address_text', 'gstin',
  'incharge_name', 'incharge_designation', 'incharge_phone', 'machine', 'work_type', 'complaint', 'cause', 'work_done', 'status', 'pending_work', 'remarks', 'materials',
  'time_in', 'time_out',
];
const JSON_FIELDS = new Set(['assistants', 'materials', 'days']);
/** latest day worked, and the day it was completed (kept when it was already completed) */
const datesOf = (r, prevCompleted = '') => {
  const last = allDays(r).reduce((m, d) => (d.date > m ? d.date : m), r.service_date);
  return { last_date: last, completed_date: r.status === 'done' ? prevCompleted || last : '' };
};

/** The report as it is stored: names tidied, customer and plant ids checked against the Quotation data. */
async function tidyReport(env, b) {
  const r = {
    service_date: s(b.service_date),
    service_person: staffName(b.service_person),
    assistants: cleanAssistants(b.assistants, b.service_person),
    customer_name: cleanText(b.customer_name),
    address_label: cleanText(b.address_label),
    address_text: s(b.address_text).replace(/\r\n?/g, '\n'),
    gstin: s(b.gstin).toUpperCase(),
    incharge_name: cleanText(b.incharge_name),
    incharge_designation: cleanText(b.incharge_designation),
    incharge_phone: cleanText(b.incharge_phone),
    machine: cleanText(b.machine).toUpperCase(),
    work_type: cleanText(b.work_type),
    complaint: s(b.complaint),
    cause: s(b.cause),
    work_done: s(b.work_done),
    time_in: s(b.time_in),
    time_out: s(b.time_out),
    status: b.status === 'pending' ? 'pending' : 'done',
    pending_work: b.status === 'pending' ? s(b.pending_work) : '',
    remarks: s(b.remarks),
    materials: Array.isArray(b.materials) ? b.materials : [],
  };
  check(validateReport({ ...b, ...r }));
  r.materials = cleanMaterials(r.materials);

  // a picked customer must still be the same company (ids from an older list may have moved)
  let customerId = Number(b.customer_id) || null;
  if (customerId) {
    const c = await master.customerById(env.QDB, customerId);
    if (!c || nameKey(c.name) !== nameKey(r.customer_name)) customerId = null;
  }
  let addressId = Number(b.address_id) || null;
  if (addressId) {
    const a = customerId ? await master.addressById(env.QDB, addressId) : null;
    if (!a || a.customer_id !== customerId) addressId = null;
  }
  return { ...r, customer_id: customerId, address_id: addressId };
}

async function saveReport(env, id, b, user) {
  const db = env.DB;
  const r = await tidyReport(env, b);
  const values = FIELDS.map((k) => (JSON_FIELDS.has(k) ? JSON.stringify(r[k]) : r[k]));
  if (id) {
    const old = await db.prepare('SELECT id, days, completed_date FROM reports WHERE id = ?').bind(id).first();
    if (!old) throw fail('Service report not found', 404);
    const days = parseJsonList(old.days);
    if (days.some((d) => d.date < r.service_date)) throw fail('A later day of this report is before this date', 400, 'service_date');
    const dates = datesOf({ ...r, days }, old.completed_date);
    await db.batch([
      db.prepare(`UPDATE reports SET ${FIELDS.map((k) => `${k} = ?`).join(', ')}, last_date = ?, completed_date = ?, updated_at = ? WHERE id = ?`)
        .bind(...values, dates.last_date, dates.completed_date, nowSql(), id),
      eventStmt(db, id, user, 'edited', 'Edited'),
    ]);
    return id;
  }
  const st = await getSettings(db);
  const fy = fyOf(r.service_date);
  // two people saving at the same moment: the second one gets the next number
  for (let attempt = 0; attempt < 5; attempt++) {
    const seq = (await nextSeq(db, st, fy)) + attempt;
    const no = formatSrNo(st.numbering.prefix, seq, fy, st.numbering.pad);
    try {
      const row = await db
        .prepare(
          `INSERT INTO reports (sr_no, seq, fy, ${FIELDS.join(', ')}, last_date, completed_date, created_by)
           VALUES (?, ?, ?, ${FIELDS.map(() => '?').join(', ')}, ?, ?, ?) RETURNING id`
        )
        .bind(no, seq, fy, ...values, ...Object.values(datesOf(r)), user || '')
        .first();
      await eventStmt(db, row.id, user, 'created', `Created ${no}`).run();
      return row.id;
    } catch (e) {
      if (!/UNIQUE/i.test(String(e?.message))) throw e;
    }
  }
  throw fail('Could not give the report a number. Please try again.', 409);
}

// ------------------------------------------------------------------ the dropdown lists
/** Our staff: everyone who has been on a report, plus names added in Settings, minus hidden ones. */
async function staffList(db) {
  const [used, manual] = await db.batch([
    db.prepare(
      `SELECT name, SUM(lead) AS lead, SUM(assist) AS assist, MAX(d) AS last FROM (
         SELECT service_person AS name, 1 AS lead, 0 AS assist, service_date AS d FROM reports WHERE service_person <> ''
         UNION ALL
         SELECT j.value AS name, 0, 1, r.service_date FROM reports r, json_each(r.assistants) j WHERE j.value <> ''
         UNION ALL
         SELECT json_extract(d.value, '$.service_person'), 1, 0, json_extract(d.value, '$.date') FROM reports r, json_each(r.days) d
         UNION ALL
         SELECT a.value, 0, 1, json_extract(d.value, '$.date') FROM reports r, json_each(r.days) d, json_each(json_extract(d.value, '$.assistants')) a
       ) WHERE name IS NOT NULL AND name <> '' GROUP BY name`
    ),
    db.prepare("SELECT name, hidden FROM picklist WHERE kind = 'staff'"),
  ]);
  const hidden = new Set(manual.results.filter((m) => m.hidden).map((m) => nameKey(m.name)));
  const byKey = new Map();
  for (const u of used.results) {
    const k = nameKey(u.name);
    if (!k || hidden.has(k)) continue;
    const prev = byKey.get(k);
    if (prev) Object.assign(prev, { lead: prev.lead + u.lead, assist: prev.assist + u.assist, last: prev.last > u.last ? prev.last : u.last });
    else byKey.set(k, { name: u.name, lead: u.lead, assist: u.assist, last: u.last });
  }
  for (const m of manual.results) if (!m.hidden && !byKey.has(nameKey(m.name))) byKey.set(nameKey(m.name), { name: m.name, lead: 0, assist: 0, last: '' });
  return [...byKey.values()].sort((a, b) => b.lead + b.assist - (a.lead + a.assist) || a.name.localeCompare(b.name));
}

async function workTypes(db) {
  const [used, manual] = await db.batch([
    db.prepare("SELECT work_type AS name, COUNT(*) AS n FROM reports WHERE work_type <> '' GROUP BY work_type COLLATE NOCASE ORDER BY n DESC"),
    db.prepare("SELECT name, hidden FROM picklist WHERE kind = 'work_type'"),
  ]);
  const hidden = new Set(manual.results.filter((m) => m.hidden).map((m) => nameKey(m.name)));
  const out = new Map();
  for (const n of [...WORK_TYPES, ...manual.results.filter((m) => !m.hidden).map((m) => m.name), ...used.results.map((u) => u.name)])
    if (!hidden.has(nameKey(n)) && !out.has(nameKey(n))) out.set(nameKey(n), n);
  return [...out.values()];
}

/** reports of one customer: by its Quotation-app id, or (typed customers) by name */
const customerWhere = (id, name) =>
  id ? ['(customer_id = ? OR (customer_id IS NULL AND customer_name = ? COLLATE NOCASE))', [id, name]] : ['customer_name = ? COLLATE NOCASE', [name]];

export function createApp() {
  const app = new Hono();

  app.use('/api/*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Cache-Control', c.res.headers.get('Cache-Control') || 'no-store');
  });
  // Only the app itself may call the API
  app.use('/api/*', cors({ origin: () => null, allowHeaders: ['Content-Type', 'Authorization'], allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'] }));
  // Changes must be sent as JSON: a form on another website cannot do that (blocks cross-site forgery).
  app.use('/api/*', async (c, next) => {
    if ((c.req.method === 'POST' || c.req.method === 'PUT') && !/^application\/json\b/i.test(c.req.header('Content-Type') || ''))
      return c.json({ error: 'Changes must be sent as JSON' }, 415);
    return next();
  });

  // ---------------------------------------------------------------- login (same as the Quotation and DC apps)
  // 1. Cloudflare Access (ACCESS_* set): Cloudflare signs people in, we check its token as well.
  // 2. App password (APP_PASSWORD, office PC): our own login screen and token.
  // 3. Neither: open, for a private office network / local testing only.
  const OPEN_PATHS = new Set(['/api/health', '/api/login', '/api/auth']);
  app.use('/api/*', async (c, next) => {
    const access = await verifyAccessJwt(c.req.header('Cf-Access-Jwt-Assertion'), c.env);
    if (access) c.set('user', access.email || 'Cloudflare Access user');
    if (c.req.method === 'OPTIONS' || OPEN_PATHS.has(c.req.path)) return next();
    if (access) return next();
    if (c.env.APP_PASSWORD) {
      const token = (c.req.header('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (await verifyToken(token, c.env)) return next();
      return c.json({ error: 'Please log in', auth: true }, 401);
    }
    if (accessConfigured(c.env)) return c.json({ error: 'Please sign in again (Cloudflare Access session missing or expired)', access: true }, 401);
    if (loginRequired(c.env)) return c.json({ error: 'Login is not set up on the server' }, 503);
    return next();
  });
  const who = (c) => c.get('user') || '';

  app.get('/api/health', (c) => c.json({ ok: true, app: 'fluidtec-service', time: new Date().toISOString() }));
  app.get('/api/auth', (c) =>
    c.json({ required: loginRequired(c.env) || accessConfigured(c.env), method: c.get('user') ? 'access' : c.env.APP_PASSWORD ? 'password' : 'none', user: c.get('user') || null })
  );
  app.post('/api/login', async (c) => {
    if (!c.env.APP_PASSWORD) return c.json({ token: '', required: false });
    const db = c.env.DB;
    const ip = c.req.header('CF-Connecting-IP') || c.req.header('X-Forwarded-For') || 'local';
    const now = Date.now();
    const fails = await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND ts > ?').bind(ip, now - 15 * 60e3).first('n');
    if (fails >= 10) return c.json({ error: 'Too many wrong attempts. Please wait 15 minutes.' }, 429);
    const { password } = await c.req.json().catch(() => ({}));
    if (!(await passwordMatches(password, c.env))) {
      await db.batch([
        db.prepare('INSERT INTO login_attempts (ip, ts) VALUES (?, ?)').bind(ip, now),
        db.prepare('DELETE FROM login_attempts WHERE ts < ?').bind(now - 864e5),
      ]);
      return c.json({ error: 'Wrong password' }, 401);
    }
    return c.json({ token: await issueToken(c.env) });
  });

  // ---------------------------------------------------------------- settings
  app.get('/api/settings', async (c) => c.json({ ...(await fullSettings(c.env)), user: who(c) }));
  app.put('/api/settings', async (c) => {
    const b = await body(c);
    const cur = await getSettings(c.env.DB);
    const startAt = {};
    for (const [fy, v] of Object.entries(b.numbering?.startAt || cur.numbering.startAt || {})) if (/^\d{2}-\d{2}$/.test(fy) && Number(v) > 0) startAt[fy] = Math.floor(Number(v));
    const next = {
      numbering: { prefix: s(b.numbering?.prefix ?? cur.numbering.prefix), pad: Number(b.numbering?.pad ?? cur.numbering.pad), startAt },
      quoteApp: s(b.quoteApp ?? cur.quoteApp).replace(/#.*$/, '').replace(/\/+$/, ''),
      dcApp: s(b.dcApp ?? cur.dcApp).replace(/#.*$/, '').replace(/\/+$/, ''),
    };
    check(validateSettings(next));
    await c.env.DB.prepare("INSERT INTO settings (key, value) VALUES ('sr', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(next)).run();
    return c.json({ ...(await fullSettings(c.env)), user: who(c) });
  });

  // ---------------------------------------------------------------- customers (Quotation app list + typed here)
  app.get('/api/customers', async (c) => {
    const db = c.env.DB;
    const [list, [stats, typed]] = await Promise.all([
      master.listCustomers(c.env.QDB),
      db.batch([
        db.prepare('SELECT customer_id, COUNT(*) AS n, MAX(service_date) AS last FROM reports WHERE customer_id IS NOT NULL GROUP BY customer_id'),
        // customers typed on reports that are not in the Quotation app's list (yet)
        db.prepare(
          `SELECT customer_name AS name, COUNT(*) AS n, MAX(service_date) AS last FROM reports
           WHERE customer_id IS NULL GROUP BY customer_name COLLATE NOCASE ORDER BY customer_name COLLATE NOCASE`
        ),
      ]).then((r) => r.map((x) => x.results)),
    ]);
    const byId = new Map(stats.map((r) => [r.customer_id, r]));
    const known = new Set(list.map((cu) => nameKey(cu.name)));
    const out = list.map((cu) => ({ ...cu, sr_count: byId.get(cu.id)?.n || 0, last_sr: byId.get(cu.id)?.last || '' }));
    for (const t of typed) {
      if (known.has(nameKey(t.name))) continue;
      const addrs = await rows(
        db.prepare(
          `SELECT address_label AS label, address_text AS address, MAX(gstin) AS gstin FROM reports WHERE customer_id IS NULL AND customer_name = ? COLLATE NOCASE
           AND (address_label <> '' OR address_text <> '') GROUP BY address_label, address_text`
        ).bind(t.name)
      );
      out.push({ id: null, typed: true, name: t.name, quote_count: 0, sr_count: t.n, last_sr: t.last, addresses: addrs.map((a, i) => ({ ...a, id: null, key: 't' + i })), contacts: [] });
    }
    return c.json(out);
  });

  /** what has been seen at one customer: machines and incharge people (for the dropdowns) */
  app.get('/api/customer-lists', async (c) => {
    const id = Number(c.req.query('id')) || null;
    const name = s(c.req.query('name'));
    if (!id && !name) return c.json({ machines: [], incharges: [] });
    const [where, params] = customerWhere(id, name);
    const db = c.env.DB;
    const [machines, incharges] = await db.batch([
      db.prepare(
        `SELECT MAX(machine) AS name, COUNT(*) AS n, MAX(service_date) AS last, GROUP_CONCAT(DISTINCT address_label) AS plants
         FROM reports WHERE ${where} AND machine <> '' GROUP BY UPPER(machine) ORDER BY last DESC`
      ).bind(...params),
      db.prepare(
        `SELECT MAX(incharge_name) AS name, MAX(incharge_designation) AS designation, MAX(incharge_phone) AS phone, COUNT(*) AS n, MAX(service_date) AS last,
           GROUP_CONCAT(DISTINCT address_label) AS plants
         FROM reports WHERE ${where} AND incharge_name <> '' GROUP BY UPPER(incharge_name) ORDER BY last DESC`
      ).bind(...params),
    ]);
    return c.json({ machines: machines.results, incharges: incharges.results });
  });

  app.get('/api/lists', async (c) => {
    const db = c.env.DB;
    const [staff, types, machines] = await Promise.all([
      staffList(db),
      workTypes(db),
      rows(db.prepare("SELECT MAX(machine) AS name, COUNT(*) AS n FROM reports WHERE machine <> '' GROUP BY UPPER(machine) ORDER BY n DESC LIMIT 300")),
    ]);
    return c.json({ staff, workTypes: types, machines });
  });

  app.get('/api/products', async (c) =>
    c.json(await master.searchProducts(c.env.QDB, { q: c.req.query('q'), customerId: c.req.query('customerId'), limit: c.req.query('limit') }))
  );

  // ---------------------------------------------------------------- picklist (Settings: our staff, types of work)
  app.get('/api/picklist', async (c) => {
    const kind = c.req.query('kind') === 'work_type' ? 'work_type' : 'staff';
    const db = c.env.DB;
    const hidden = await rows(db.prepare('SELECT name FROM picklist WHERE kind = ? AND hidden = 1 ORDER BY name').bind(kind));
    return c.json({ list: kind === 'staff' ? await staffList(db) : (await workTypes(db)).map((name) => ({ name })), hidden: hidden.map((h) => h.name) });
  });
  /** add a name, or take it off / put it back on the dropdown */
  app.post('/api/picklist', async (c) => {
    const b = await body(c);
    const kind = b.kind === 'work_type' ? 'work_type' : 'staff';
    const name = kind === 'staff' ? staffName(b.name) : cleanText(b.name);
    if (!name) throw fail('Enter a name', 400, 'name');
    if (name.length > 100) throw fail('Name is too long', 400, 'name');
    await c.env.DB.prepare(
      'INSERT INTO picklist (kind, name, hidden) VALUES (?, ?, ?) ON CONFLICT(kind, name) DO UPDATE SET hidden = excluded.hidden'
    ).bind(kind, name, b.hidden ? 1 : 0).run();
    return c.json({ ok: true });
  });
  /** a misspelt staff name: changed on every report (e.g. PANEER -> PANNEER) */
  app.post('/api/picklist/rename', async (c) => {
    const b = await body(c);
    const from = staffName(b.from);
    const to = staffName(b.to);
    if (!from || !to) throw fail('Enter both names', 400, 'to');
    if (to.length > 100) throw fail('Name is too long', 400, 'to');
    const db = c.env.DB;
    const list = await rows(
      db
        .prepare('SELECT id, service_person, assistants, days FROM reports WHERE service_person = ? OR instr(assistants, ?) > 0 OR instr(days, ?) > 0')
        .bind(from, JSON.stringify(from), JSON.stringify(from))
    );
    const swap = (lead, assistants) => {
      const l = lead === from ? to : lead;
      return [l, cleanAssistants((assistants || []).map((a) => (a === from ? to : a)), l)];
    };
    const stmts = [];
    for (const r of list) {
      const [lead, assistants] = swap(r.service_person, parseJsonList(r.assistants));
      const days = parseJsonList(r.days).map((d) => {
        const [l, a] = swap(d.service_person, d.assistants);
        return { ...d, service_person: l, assistants: a };
      });
      stmts.push(db.prepare('UPDATE reports SET service_person = ?, assistants = ?, days = ? WHERE id = ?').bind(lead, JSON.stringify(assistants), JSON.stringify(days), r.id));
    }
    stmts.push(db.prepare("DELETE FROM picklist WHERE kind = 'staff' AND name = ?").bind(from));
    stmts.push(db.prepare("INSERT INTO picklist (kind, name, hidden) VALUES ('staff', ?, 0) ON CONFLICT(kind, name) DO UPDATE SET hidden = 0").bind(to));
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    return c.json({ ok: true, changed: list.length });
  });

  // ---------------------------------------------------------------- service reports
  app.get('/api/reports', async (c) => {
    const q = s(c.req.query('q')).slice(0, 100);
    const filter = s(c.req.query('filter'));
    const where = [];
    const params = [];
    if (q) {
      for (const w of q.split(/\s+/).slice(0, 5)) {
        where.push(
          `(sr_no LIKE ? OR customer_name LIKE ? OR address_label LIKE ? OR excel_customer LIKE ? OR machine LIKE ? OR service_person LIKE ?
            OR assistants LIKE ? OR incharge_name LIKE ? OR work_done LIKE ? OR complaint LIKE ? OR pending_work LIKE ? OR work_type LIKE ?
            OR cause LIKE ? OR days LIKE ?)`
        );
        params.push(...Array(14).fill(`%${w}%`));
      }
    }
    const today = todayIST();
    if (filter === 'pending') where.push("status = 'pending'");
    else if (filter === 'month') {
      where.push('last_date >= ?');
      params.push(today.slice(0, 8) + '01');
    } else if (filter === 'today') {
      where.push('(service_date = ? OR instr(days, ?) > 0)');
      params.push(today, `"date":"${today}"`);
    }
    const staff = staffName(c.req.query('staff'));
    if (staff) {
      where.push('(service_person = ? OR instr(assistants, ?) > 0 OR instr(days, ?) > 0)');
      params.push(staff, JSON.stringify(staff), JSON.stringify(staff));
    }
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (validDate(from)) {
      where.push('service_date >= ?');
      params.push(from);
    }
    if (validDate(to)) {
      where.push('service_date <= ?');
      params.push(to);
    }
    const list = await rows(
      c.env.DB.prepare(
        `SELECT id, sr_no, service_date, service_person, assistants, customer_id, customer_name, address_label, incharge_name, machine, work_type,
           substr(work_done, 1, 200) AS work_done, substr(complaint, 1, 200) AS complaint, status, substr(pending_work, 1, 200) AS pending_work, source,
           json_array_length(materials) AS material_count, json_array_length(days) + 1 AS day_count, last_date, completed_date
         FROM reports ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY last_date DESC, id DESC LIMIT 200`
      ).bind(...params)
    );
    return c.json(list.map((r) => ({ ...r, assistants: parseJsonList(r.assistants), day: dayName(r.service_date) })));
  });

  app.get('/api/reports/summary', async (c) => {
    const today = todayIST();
    const r = await c.env.DB.prepare(
      `SELECT
         SUM(service_date = ? OR instr(days, ?) > 0) AS today,
         SUM(last_date >= ?) AS month,
         SUM(status = 'pending') AS pending,
         COUNT(*) AS total
       FROM reports`
    ).bind(today, `"date":"${today}"`, today.slice(0, 8) + '01').first();
    return c.json({ today: r.today || 0, month: r.month || 0, pending: r.pending || 0, total: r.total || 0, date: today });
  });

  app.get('/api/reports/next-number', async (c) => {
    const date = validDate(c.req.query('date')) ? c.req.query('date') : todayIST();
    const st = await getSettings(c.env.DB);
    const fy = fyOf(date);
    return c.json({ sr_no: formatSrNo(st.numbering.prefix, await nextSeq(c.env.DB, st, fy), fy, st.numbering.pad) });
  });

  /** the last report at this customer (to repeat the incharge person and machine) */
  app.get('/api/reports/last', async (c) => {
    const id = Number(c.req.query('id')) || null;
    const name = s(c.req.query('name'));
    if (!id && !name) return c.json(null);
    const [where, params] = customerWhere(id, name);
    const r = await c.env.DB.prepare(`SELECT * FROM reports WHERE ${where} ORDER BY last_date DESC, id DESC LIMIT 1`).bind(...params).first();
    return c.json(r ? asReport(r) : null);
  });

  /** every report in a period, in full (staff work report: computed in the app, src/lib/staffReport.js) */
  app.get('/api/reports/range', async (c) => {
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (!validDate(from) || !validDate(to) || from > to) throw fail('Choose the period (from and to dates)');
    // a job that started before the period but was worked on in it counts too (its later days)
    const list = await rows(
      c.env.DB.prepare('SELECT * FROM reports WHERE service_date <= ? AND last_date >= ? ORDER BY service_date, id LIMIT 5000').bind(to, from)
    );
    return c.json(list.map(asReport));
  });

  app.get('/api/reports/:id', async (c) => c.json(await mustLoad(c.env.DB, idParam(c))));
  app.post('/api/reports', async (c) => c.json(await mustLoad(c.env.DB, await saveReport(c.env, null, await body(c), who(c)))));
  app.put('/api/reports/:id', async (c) => c.json(await mustLoad(c.env.DB, await saveReport(c.env, idParam(c), await body(c), who(c)))));
  app.delete('/api/reports/:id', async (c) => {
    const id = idParam(c);
    const db = c.env.DB;
    await db.batch([db.prepare('DELETE FROM report_events WHERE report_id = ?').bind(id), db.prepare('DELETE FROM reports WHERE id = ?').bind(id)]);
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- more days of work on the same report
  /** add (n absent) or change day n (2, 3 ...): the day's team and work, and whether the job is now completed */
  const saveDay = async (c, n) => {
    const db = c.env.DB;
    const r = await mustLoad(db, idParam(c));
    const b = await body(c);
    const d = { ...b, service_person: staffName(b.service_person), assistants: cleanAssistants(b.assistants, b.service_person) };
    check(validateDay(d, r));
    const days = [...r.days];
    const [clean] = cleanDays([d]);
    if (n) {
      if (!days[n - 2]) throw fail('Day not found', 404);
      days[n - 2] = clean;
    } else days.push(clean);
    const sorted = cleanDays(days);
    const status = b.status === 'pending' ? 'pending' : 'done';
    const next = { ...r, days: sorted, status };
    const dates = datesOf(next, status === 'done' ? (n ? r.completed_date : '') : '');
    const dayNo = sorted.findIndex((x) => x.date === clean.date && x.work_done === clean.work_done) + 2;
    const text = `${n ? 'Day ' + dayNo + ' changed' : 'Day ' + dayNo + ' added'} (${fmtDate(clean.date)})${status === 'done' ? ' – completed' : ' – still pending'}`;
    await db.batch([
      db
        .prepare('UPDATE reports SET days = ?, status = ?, pending_work = ?, last_date = ?, completed_date = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(sorted), status, status === 'pending' ? s(b.pending_work) : '', dates.last_date, dates.completed_date, nowSql(), r.id),
      eventStmt(db, r.id, who(c), status === 'done' ? 'completed' : 'day', text),
    ]);
    return c.json(await mustLoad(db, r.id));
  };
  app.post('/api/reports/:id/days', (c) => saveDay(c, 0));
  app.put('/api/reports/:id/days/:n', (c) => {
    const n = Number(c.req.param('n'));
    if (!Number.isInteger(n) || n < 2) throw fail('Invalid day');
    return saveDay(c, n);
  });
  app.delete('/api/reports/:id/days/:n', async (c) => {
    const db = c.env.DB;
    const r = await mustLoad(db, idParam(c));
    const n = Number(c.req.param('n'));
    if (!Number.isInteger(n) || n < 2 || !r.days[n - 2]) throw fail('Day not found', 404);
    const days = r.days.filter((_, i) => i !== n - 2);
    const dates = datesOf({ ...r, days }, r.completed_date);
    await db.batch([
      db.prepare('UPDATE reports SET days = ?, last_date = ?, completed_date = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(days), dates.last_date, dates.completed_date, nowSql(), r.id),
      eventStmt(db, r.id, who(c), 'day-removed', `Day ${n} removed (${fmtDate(r.days[n - 2].date)})`),
    ]);
    return c.json(await mustLoad(db, r.id));
  });

  /** "Make quotation" / "Make DC" pressed: noted in the report's history */
  app.post('/api/reports/:id/started', async (c) => {
    const id = idParam(c);
    const b = await body(c);
    const r = await mustLoad(c.env.DB, id);
    const text = b.what === 'dc' ? `Delivery challan started (${DC_KINDS.find((k) => k.id === b.kind)?.label || 'DC'})` : 'Quotation started';
    await eventStmt(c.env.DB, r.id, who(c), b.what === 'dc' ? 'dc' : 'quote', text).run();
    return c.json({ ok: true });
  });

  /** quotations and challans made from this report (found by its number in their reference / note) */
  app.get('/api/reports/:id/links', async (c) => {
    const r = await mustLoad(c.env.DB, idParam(c));
    const [quotes, dcs] = await Promise.all([master.quotesFor(c.env.QDB, r.sr_no), master.challansFor(c.env.DCDB, r.sr_no)]);
    return c.json({ quotes, dcs, dcLinked: !!c.env.DCDB });
  });

  // ---------------------------------------------------------------- export (opens in Excel, same columns as the sheet)
  app.get('/api/export/reports.csv', async (c) => {
    const from = validDate(c.req.query('from')) ? c.req.query('from') : '2000-01-01';
    const to = validDate(c.req.query('to')) ? c.req.query('to') : '2100-12-31';
    // one row per day worked (as in the Excel sheet); a job over several days has a row for each day
    const list = (await rows(c.env.DB.prepare('SELECT * FROM reports WHERE service_date <= ? AND last_date >= ? ORDER BY service_date, id').bind(to, from))).map(asReport);
    const dayRows = list.flatMap((r) => allDays(r).filter((d) => d.date >= from && d.date <= to).map((d) => ({ r, d })));
    dayRows.sort((a, b) => a.d.date.localeCompare(b.d.date) || a.r.id - b.r.id);
    const nAssist = Math.max(4, ...dayRows.map(({ d }) => (d.assistants || []).length));
    const head = [
      'SR NO', 'DAY NO', 'SERVICE DATE', 'DAY', 'MONTH', 'SERVICE PERSON', ...Array.from({ length: nAssist }, (_, i) => `ASSIT ${i + 1}`),
      'CUSTOMER NAME', 'PLANT', 'INCHARGE PERSON', 'MACHINE DETAILS', 'TYPE OF WORK', 'TIME IN', 'TIME OUT', 'COMPLAINT', 'CAUSE', 'SERVICE ATTENDED',
      'STATUS', 'PENDING WORK', 'MATERIALS NEEDED', 'REMARKS',
    ];
    const lines = [head.join(',')];
    for (const { r, d: day } of dayRows) {
      const [y, m, d] = day.date.split('-');
      const first = day.day === 1;
      lines.push(
        [
          r.sr_no, day.day, `${d}-${m}-${y}`, dayName(day.date), monthName(day.date), day.service_person ? `MR. ${day.service_person}` : '',
          ...Array.from({ length: nAssist }, (_, i) => (day.assistants || [])[i] || 'NIL'),
          r.customer_name, r.address_label, r.incharge_name, r.machine, r.work_type, day.time_in, day.time_out,
          first ? r.complaint : '', first ? r.cause : '', day.work_done, statusOf(r.status).label, r.pending_work,
          first ? r.materials.map((x) => `${x.description.split('\n')[0]} x ${x.qty} ${x.unit}`).join('; ') : '', first ? r.remarks : '',
        ]
          .map(csvCell)
          .join(',')
      );
    }
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="service-reports-${from}-to-${to}.csv"`);
    return c.body('﻿' + lines.join('\r\n') + '\r\n');
  });

  app.get('/api/backup', async (c) => {
    const db = c.env.DB;
    const tables = ['reports', 'report_events', 'picklist', 'settings'];
    const res = await db.batch(tables.map((t) => db.prepare(`SELECT * FROM ${t}`)));
    const dump = { exported_at: new Date().toISOString() };
    tables.forEach((t, i) => (dump[t] = res[i].results));
    c.header('Content-Disposition', `attachment; filename="fluidtec-service-backup-${todayIST()}.json"`);
    return c.json(dump);
  });

  app.all('/api/*', (c) => c.json({ error: 'Unknown API route' }, 404));
  app.onError((err, c) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    const message = err.status ? err.message : 'Something went wrong on the server. Please try again.';
    return c.json({ error: message, ...(err.field ? { field: err.field } : {}) }, status);
  });
  return app;
}

/** A CSV cell. Text that Excel would run as a formula (=, +, -, @) is made plain text. */
export function csvCell(v) {
  let t = v == null ? '' : String(v).replace(/\r\n?/g, '\n');
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
