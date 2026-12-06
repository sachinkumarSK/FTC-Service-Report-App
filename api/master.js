// The Quotation app's database (binding "QDB"): customers, plants, contact people, products, quotations.
// On Cloudflare this is the Quotation app's own D1 database (fluidtec-quotation), shared, not copied.
// On a PC it is a duplicate of it (data/quotation.db). This app ONLY READS it: every query in this file
// is a SELECT. Customers, plants and people typed on a service report are kept in the service database
// (on the reports themselves) and offered from there; the Quotation app adds them to its own list when
// a quotation is made from the report.

const s = (v) => (v == null ? '' : String(v).trim());
const rows = async (stmt) => (await stmt.all()).results;

// Columns the Quotation app added later. A duplicate made from an older Quotation database may not have
// them, so they are checked once and the queries below work either way.
const versions = new WeakMap();
export async function quoteSchema(qdb) {
  if (versions.has(qdb)) return versions.get(qdb);
  let v = { contactPlant: true, productKind: true };
  try {
    const [c, p] = await qdb.batch(['contacts', 'products'].map((t) => qdb.prepare(`PRAGMA table_info(${t})`)));
    const has = (r, col) => r.results.some((x) => x.name === col);
    if (c.results.length && p.results.length) v = { contactPlant: has(c, 'address_id'), productKind: has(p, 'kind') };
  } catch {
    // cannot tell: assume the current version
  }
  versions.set(qdb, v);
  return v;
}

/** Every customer with their plants and contact people. */
export async function listCustomers(qdb) {
  const v = await quoteSchema(qdb);
  const [cs, as, ks] = await qdb.batch([
    qdb.prepare(
      `SELECT c.id, c.name, c.phone,
         (SELECT COUNT(*) FROM quotes q WHERE q.customer_id = c.id) AS quote_count
       FROM customers c ORDER BY c.name COLLATE NOCASE`
    ),
    qdb.prepare('SELECT id, customer_id, label, address, gstin FROM addresses ORDER BY sort, id'),
    qdb.prepare(`SELECT id, customer_id, name, designation, phone, ${v.contactPlant ? 'address_id' : 'NULL AS address_id'} FROM contacts ORDER BY sort, id`),
  ]);
  const byId = new Map(cs.results.map((x) => [x.id, { ...x, addresses: [], contacts: [] }]));
  as.results.forEach((a) => byId.get(a.customer_id)?.addresses.push(a));
  ks.results.forEach((k) => byId.get(k.customer_id)?.contacts.push(k));
  return [...byId.values()];
}

/** { id, name } of a customer, to check that an id sent by the app still means the same company. */
export const customerById = (qdb, id) => qdb.prepare('SELECT id, name FROM customers WHERE id = ?').bind(id).first();
export const addressById = (qdb, id) => qdb.prepare('SELECT id, customer_id, label, address, gstin FROM addresses WHERE id = ?').bind(id).first();

// ------------------------------------------------------------------ products (materials needed)
// Search ignores spaces and punctuation, the same way the Quotation and DC apps do ("1re7d" finds "1RE-7D").
const SEARCH_DROP = [' ', '\t', '\r', '\n', '-', '.', '/', '\\', '(', ')', '[', ']', '"', "'", '`', ',', ';', ':', '_', '&', '+', '*', '#', '%', '×'];
const SEARCH_TEXT = SEARCH_DROP.reduce((sql, ch) => `replace(${sql}, '${ch.replace(/'/g, "''")}', '')`, 'lower(name || description || code)');
export const searchWords = (q) =>
  s(q)
    .toLowerCase()
    .split(/\s+/)
    .map((w) => [...w].filter((ch) => !SEARCH_DROP.includes(ch)).join(''))
    .filter(Boolean)
    .slice(0, 6)
    .map((w) => w.slice(0, 40));

/**
 *   q          every word must appear in the name, description or HSN/SAC code
 *   customerId with no q: what this customer was quoted before
 */
export async function searchProducts(qdb, { q = '', customerId = 0, limit = 15 } = {}) {
  const cid = Number(customerId) || 0;
  const lim = Math.min(Math.max(Number(limit) || 15, 1), 50);
  const { productKind } = await quoteSchema(qdb);
  const words = searchWords(q);
  let pick;
  const params = [];
  if (words.length) {
    pick = `SELECT * FROM products WHERE ${words.map(() => `${SEARCH_TEXT} LIKE ?`).join(' AND ')} ORDER BY updated_at DESC LIMIT 200`;
    params.push(...words.map((w) => `%${w}%`));
  } else if (cid) {
    pick = `SELECT p.* FROM products p JOIN (
              SELECT qi.product_id AS pid, MAX(q.quote_date) AS d FROM quote_items qi JOIN quotes q ON q.id = qi.quote_id
              WHERE q.customer_id = ? AND qi.product_id IS NOT NULL GROUP BY qi.product_id ORDER BY d DESC LIMIT ?
            ) u ON u.pid = p.id`;
    params.push(cid, lim);
  } else {
    pick = 'SELECT * FROM products ORDER BY updated_at DESC LIMIT ?';
    params.push(lim);
  }
  const list = await rows(
    qdb
      .prepare(
        `SELECT p.id, p.name, p.description, p.code_type, p.code, p.unit, ${productKind ? 'p.kind' : "'product' AS kind"},
           (SELECT COUNT(*) FROM quote_items qi WHERE qi.product_id = p.id) AS used_count
         FROM (${pick}) p`
      )
      .bind(...params)
  );
  list.sort((a, b) => b.used_count - a.used_count);
  return list.slice(0, lim);
}

// ------------------------------------------------------------------ quotations made from a report
/** Quotations whose reference names the report (the Quotation app writes "Service Report <no> dt …"). */
export async function quotesFor(qdb, srNo) {
  if (!s(srNo)) return [];
  const where = 'WHERE instr(reference, ?) > 0 OR instr(subject, ?) > 0 ORDER BY quote_date DESC, id DESC LIMIT 20';
  try {
    // the Quotation app's status, by the same rules as its own screen (src/lib/status.js quoteState) for the
    // settled states; anything still open shows as "Awaiting order"
    const list = await rows(
      qdb
        .prepare(
          `SELECT id, quote_no, quote_date, customer_name, subject, grand_total, status, dc_state,
             EXISTS (SELECT 1 FROM quotes r WHERE r.revision_of = quotes.id) AS revised
           FROM quotes ${where}`
        )
        .bind(srNo, srNo)
    );
    return list.map((q) => ({ ...q, state: quoteState(q) }));
  } catch {
    // an older Quotation database (no status columns): the quotations without a status
    try {
      return await rows(qdb.prepare(`SELECT id, quote_no, quote_date, customer_name, subject, grand_total FROM quotes ${where}`).bind(srNo, srNo));
    } catch {
      return [];
    }
  }
}

const QUOTE_STATES = {
  revised: 'Revised',
  cleared: 'Cleared (SO + bill)',
  billed: 'Billed (SO pending)',
  ordered: 'Order received',
  closed: 'Closed',
  awaiting: 'Awaiting order',
};
export function quoteState(q) {
  const id = q.revised
    ? 'revised'
    : q.status === 'cleared' || q.dc_state === 'cleared'
      ? 'cleared'
      : q.dc_state === 'billed'
        ? 'billed'
        : q.status === 'ordered' || q.dc_state === 'ordered'
          ? 'ordered'
          : q.status === 'closed'
            ? 'closed'
            : 'awaiting';
  return { id, label: QUOTE_STATES[id] };
}

/** Challans in the DC app whose note names the report (the DC app writes "Service Report <no> dt …"). */
export async function challansFor(dcdb, srNo) {
  if (!dcdb || !s(srNo)) return [];
  try {
    return await rows(
      dcdb
        .prepare(
          `SELECT id, dc_no, dc_date, dc_type, status, customer_name FROM challans
           WHERE instr(notes, ?) > 0 ORDER BY dc_date DESC, id DESC LIMIT 20`
        )
        .bind(srNo)
    );
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ letterhead (for the printed report)
export const DEFAULT_COMPANY = {
  name: 'FLUIDTEC CONTROLS',
  address: 'No SP 49 A, 8th Street, 3rd Main Road, Ambattur Industrial Estate,\nChennai – 600058.',
  phone: '044-26250854; 9841727799',
  email: 'fluidteccontrols@gmail.com',
  website: 'www.fluidteccontrols.com',
  gstin: '33AGJPM2294D1ZJ',
};
/** Company details, signature and signatory from the Quotation app's settings: the same letterhead as quotations and challans. */
export async function quoteSettings(qdb) {
  let v = {};
  try {
    const row = await qdb.prepare("SELECT value FROM settings WHERE key = 'app'").first();
    v = row ? JSON.parse(row.value) : {};
  } catch {
    v = {};
  }
  return {
    company: { ...DEFAULT_COMPANY, ...(v.company && typeof v.company === 'object' ? v.company : {}) },
    signature: typeof v.signature === 'string' && v.signature.startsWith('data:image/') ? v.signature : '',
    signatory: s(v.quote?.signatory),
  };
}
