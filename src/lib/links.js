// "Make quotation" and "Make DC" from a service report: open the Quotation app or the DC app with a new
// quotation / challan already filled in (customer, plant, incharge person, materials needed). The report
// travels in the link itself, after "#", so it is never sent to any server:
//   <quotation app>/#/quote/new?sr=<JSON>
//   <DC app>/#/dc/new?type=<kind>&sr=<JSON>
// The other app checks everything it receives (the customer is matched by name, product ids are checked
// when it saves). Same shape as the DC app's "Make quotation" link, plus the report's number and machine.

export const LIVE_QUOTE_APP = 'https://quote.fluidteccontrols.com';
export const LIVE_DC_APP = 'https://dc.fluidteccontrols.com';

/** "https://quote.example.com/" -> "https://quote.example.com"; anything that is not http(s) -> '' */
export function cleanAppUrl(url) {
  const u = String(url || '').trim().replace(/#.*$/, '').replace(/\/+$/, '');
  return /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(u) ? u : '';
}

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

/**
 * What is sent: only what a quotation / challan needs.
 * opts (DC only): { items: the materials going on the challan, return_date, purpose, note }
 */
export function reportForLink(r, opts = {}) {
  return {
    v: 1,
    sr_no: str(r.sr_no, 40),
    sr_date: str(r.service_date, 10),
    machine: str(r.machine, 150),
    work: str(r.status === 'pending' && r.pending_work ? r.pending_work : r.work_done || r.complaint, 300),
    customer: {
      id: Number(r.customer_id) || null,
      name: str(r.customer_name, 150),
      address_id: Number(r.address_id) || null,
      address_label: str(r.address_label, 80),
      address_text: str(r.address_text, 600),
      gstin: str(r.gstin, 15),
      contact: str(r.incharge_name, 100),
      designation: str(r.incharge_designation, 100),
      phone: str(r.incharge_phone, 60),
    },
    ...(opts.return_date ? { return_date: str(opts.return_date, 10) } : {}),
    ...(opts.purpose ? { purpose: str(opts.purpose, 120) } : {}),
    ...(opts.note ? { note: str(opts.note, 300) } : {}),
    items: (opts.items || r.materials || [])
      .filter((m) => String(m.description || '').trim())
      .slice(0, 60)
      .map((m) => ({
        product_id: Number(m.product_id) || null,
        description: String(m.description).trim().slice(0, 4000),
        code_type: str(m.code_type, 10),
        code: str(m.code, 20),
        qty: Number(m.qty) || 1,
        unit: str(m.unit, 20),
      })),
  };
}

// our own tools are not sold: they never go onto the quotation
export const quoteLink = (r, base) =>
  `${cleanAppUrl(base) || LIVE_QUOTE_APP}/#/quote/new?sr=${encodeURIComponent(JSON.stringify(reportForLink(r, { items: (r.materials || []).filter((m) => m.kind !== 'tool') })))}`;

/** The kinds of challan in the DC app (ids are the DC app's). */
export const DC_KINDS = [
  { id: 'returnable', label: 'Returnable', hint: 'Our tools / equipment taken for the job, coming back' },
  { id: 'supply', label: 'Unbilled', hint: 'Material going before the bill' },
  { id: 'nonreturnable', label: 'Billed', hint: 'Repaired / billed material going for good' },
];

/**
 * "Raise DC" choices. type: the DC app's kind; materials: which material types are ticked first;
 * purpose / note: filled on the challan; returnDays: the return date offered (returnable only).
 */
export const DC_CHOICES = [
  { id: 'tools', type: 'returnable', label: 'Returnable – our tools', hint: 'Tools / equipment for the job: must come back', materials: ['tool'], purpose: 'Service work at customer site', returnDays: 7 },
  {
    id: 'trial', type: 'returnable', label: 'Returnable – for trial', hint: 'Pumps / items of different sizes: the one that fits stays, the rest come back',
    materials: ['trial'], purpose: 'Demo / trial', returnDays: 7, note: 'Sent for trial: the items not used are to be returned.',
  },
  { id: 'billed', type: 'nonreturnable', label: 'Billed', hint: 'Spares / material going for good', materials: ['spare'] },
  { id: 'unbilled', type: 'supply', label: 'Unbilled', hint: 'Material going before the bill', materials: ['spare'] },
];

export const dcLink = (r, kind, base, opts = {}) =>
  `${cleanAppUrl(base) || LIVE_DC_APP}/#/dc/new?type=${encodeURIComponent(kind || 'supply')}&sr=${encodeURIComponent(JSON.stringify(reportForLink(r, opts)))}`;
