// Input checks for a service report. The app shows the messages next to the fields; the server runs
// the same checks before saving. Each problem: { field, message }.

export const LIMITS = {
  name: 150,
  label: 80,
  address: 600,
  person: 100,
  phone: 60,
  machine: 150,
  workType: 80,
  text: 3000,
  assistants: 10,
  materials: 60,
  description: 4000,
  code: 20,
  unit: 20,
  maxQty: 1e6,
};

const s = (v) => (v == null ? '' : String(v)).trim();
const tooLong = (v, max) => s(v).length > max;
export const validDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(s(v)) && !Number.isNaN(new Date(s(v) + 'T00:00:00Z').getTime());

export function validateReport(r) {
  const out = [];
  const add = (field, message) => out.push({ field, message });

  if (!validDate(r.service_date)) add('service_date', 'Enter the service date');
  if (!s(r.service_person)) add('service_person', 'Choose the service person');
  else if (tooLong(r.service_person, LIMITS.person)) add('service_person', 'Name is too long');
  const assistants = Array.isArray(r.assistants) ? r.assistants : [];
  if (assistants.length > LIMITS.assistants) add('assistants', `At most ${LIMITS.assistants} assistants`);
  assistants.forEach((a, i) => tooLong(a, LIMITS.person) && add(`assistants.${i}`, `Assistant ${i + 1}: name is too long`));

  if (!s(r.customer_name)) add('customer_name', 'Choose the customer');
  else if (tooLong(r.customer_name, LIMITS.name)) add('customer_name', `Company name is too long (max ${LIMITS.name})`);
  if (tooLong(r.address_label, LIMITS.label)) add('address_label', `Plant name is too long (max ${LIMITS.label})`);
  if (tooLong(r.address_text, LIMITS.address)) add('address_text', 'Address is too long');
  if (tooLong(r.incharge_name, LIMITS.person)) add('incharge_name', 'Name is too long');
  if (tooLong(r.incharge_designation, LIMITS.person)) add('incharge_designation', 'Designation is too long');
  if (tooLong(r.incharge_phone, LIMITS.phone)) add('incharge_phone', 'Phone number is too long');

  if (tooLong(r.machine, LIMITS.machine)) add('machine', `Machine details are too long (max ${LIMITS.machine})`);
  if (tooLong(r.work_type, LIMITS.workType)) add('work_type', 'Type of work is too long');
  if (!s(r.work_done) && !s(r.complaint)) add('work_done', 'Write the solution / work done');
  for (const k of ['time_in', 'time_out']) if (r[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s(r[k]))) add(k, 'Enter the time as HH:MM');
  for (const k of ['complaint', 'cause', 'work_done', 'pending_work', 'remarks']) if (tooLong(r[k], LIMITS.text)) add(k, `Too long (max ${LIMITS.text} characters)`);
  if (r.status === 'pending' && !s(r.pending_work)) add('pending_work', 'Write what is still pending');
  if (r.status && !['done', 'pending'].includes(r.status)) add('status', 'Unknown status');

  const materials = Array.isArray(r.materials) ? r.materials : [];
  if (materials.length > LIMITS.materials) add('materials', `At most ${LIMITS.materials} materials`);
  materials.forEach((m, i) => {
    const f = (k) => `materials.${m?.key ?? i}.${k}`;
    if (tooLong(m?.description, LIMITS.description)) add(f('description'), `Material ${i + 1}: description is too long`);
    if (m?.qty !== '' && m?.qty != null && !(Number(m.qty) > 0)) add(f('qty'), `Material ${i + 1}: quantity must be more than 0`);
    else if (Number(m?.qty) > LIMITS.maxQty) add(f('qty'), `Material ${i + 1}: quantity is too large`);
    if (tooLong(m?.unit, LIMITS.unit)) add(f('unit'), `Material ${i + 1}: unit is too long`);
    if (tooLong(m?.code, LIMITS.code)) add(f('code'), `Material ${i + 1}: HSN / SAC code is too long`);
  });
  return out;
}

/** One more day of work on a report ("Add next day"). */
export function validateDay(d, report) {
  const out = [];
  const add = (field, message) => out.push({ field, message });
  if (!validDate(d.date)) add('date', 'Enter the date');
  else if (report && d.date < report.service_date) add('date', 'The day cannot be before the report date');
  if (!s(d.service_person)) add('service_person', 'Choose the service person');
  else if (tooLong(d.service_person, LIMITS.person)) add('service_person', 'Name is too long');
  if ((Array.isArray(d.assistants) ? d.assistants : []).length > LIMITS.assistants) add('assistants', `At most ${LIMITS.assistants} assistants`);
  if (!s(d.work_done)) add('work_done', 'Write the work done that day');
  else if (tooLong(d.work_done, LIMITS.text)) add('work_done', `Too long (max ${LIMITS.text} characters)`);
  for (const k of ['time_in', 'time_out']) if (d[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s(d[k]))) add(k, 'Enter the time as HH:MM');
  if (d.status === 'pending' && !s(d.pending_work)) add('pending_work', 'Write what is still pending');
  return out;
}

export function validateSettings(st) {
  const out = [];
  const p = s(st?.numbering?.prefix);
  if (!p) out.push({ field: 'numbering.prefix', message: 'Enter the number prefix, e.g. FTC/SR/' });
  else if (p.length > 12) out.push({ field: 'numbering.prefix', message: 'The prefix is too long (max 12)' });
  const pad = Number(st?.numbering?.pad);
  if (!(pad >= 1 && pad <= 6)) out.push({ field: 'numbering.pad', message: 'Digits must be 1 to 6' });
  for (const k of ['quoteApp', 'dcApp'])
    if (s(st?.[k]) && !/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(s(st[k]))) out.push({ field: k, message: 'Enter an address starting with http:// or https://' });
  return out;
}

/** { field: message } for showing next to the fields (first message per field) */
export const byField = (list) => list.reduce((m, p) => (m[p.field] ? m : { ...m, [p.field]: p.message }), {});
