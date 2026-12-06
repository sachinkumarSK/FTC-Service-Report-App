import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API, peek } from '../api.js';
import { navigate, goBack } from '../App.jsx';
import { useBackHandler } from '../lib/native.js';
import { Icon, Field, Autocomplete, matches, useToast, Spinner, ErrorBox, StepTitle, showProblems } from '../components/ui.jsx';
import { validateReport, byField } from '../lib/validate.js';
import { fmtDate, todayISO, firstLine } from '../lib/format.js';
import { addDays } from '../lib/calc.js';
import { plainText } from '../lib/rich.js';
import { nameKey, staffName, dayName, STATUSES, MATERIAL_KINDS } from '../lib/sr.js';

let keySeq = 0;
const newKey = () => 'm' + ++keySeq;
const blankMaterial = (kind = 'spare') => ({ key: newKey(), product_id: null, description: '', code_type: 'HSN', code: '', qty: 1, unit: 'No', kind });

const blankReport = () => ({
  id: null,
  sr_no: '',
  service_date: todayISO(),
  service_person: '',
  assistants: [],
  customer_id: null,
  address_id: null,
  customer_name: '',
  address_label: '',
  address_text: '',
  gstin: '',
  incharge_name: '',
  incharge_designation: '',
  incharge_phone: '',
  machine: '',
  work_type: '',
  complaint: '',
  cause: '',
  work_done: '',
  time_in: '',
  time_out: '',
  status: 'done',
  pending_work: '',
  remarks: '',
  materials: [],
});

const addrPatch = (a) =>
  a ? { address_id: a.id || null, address_label: a.label || '', address_text: a.address || '', gstin: a.gstin || '' } : { address_id: null, address_label: '', address_text: '', gstin: '' };
const sameAddr = (a, r) => (a.id ? r.address_id === a.id : !r.address_id && a.label === r.address_label && a.address === r.address_text);
const plantName = (a) => a.label || a.address.split('\n').filter(Boolean).slice(-1)[0] || 'Address';
const inPlants = (plants, label) => !!label && String(plants || '').split(',').includes(label);

// customers with service visits first, then the most quoted ones
function rankCustomers(list, text) {
  const t = String(text || '').trim().toLowerCase();
  const score = (c) => {
    const n = c.name.toLowerCase();
    return !t ? 0 : n.startsWith(t) ? 0 : n.includes(t) ? 1 : 2;
  };
  return [...list].sort((a, b) => score(a) - score(b) || (b.sr_count || 0) - (a.sr_count || 0) || (b.quote_count || 0) - (a.quote_count || 0));
}

export default function SrEditor({ id, query = {} }) {
  const toast = useToast();
  const [r, setR] = useState(null);
  const [customers, setCustomers] = useState(() => peek('/customers') || []);
  const [customer, setCustomer] = useState(null);
  const [lists, setLists] = useState(() => peek('/lists') || { staff: [], workTypes: [], machines: [] });
  const [seen, setSeen] = useState({ machines: [], incharges: [] }); // at the chosen customer
  const [lastVisit, setLastVisit] = useState(null);
  const [nextNo, setNextNo] = useState('');
  const [newAddress, setNewAddress] = useState(false);
  const [assistDraft, setAssistDraft] = useState('');
  const [found, setFound] = useState({}); // material key -> product search results
  const searchTimers = useRef({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [touched, setTouched] = useState(false);
  const [checked, setChecked] = useState(false);
  const [errors, setErrors] = useState({});
  const [copiedFrom, setCopiedFrom] = useState(null);

  const set = useCallback((patch) => setR((prev) => ({ ...prev, ...patch })), []);
  const leave = () => {
    if (!touched || window.confirm('Leave without saving? The changes on this report will be lost.')) goBack();
  };
  useBackHandler(leave, touched && !saving, 0);

  // ---------------------------------------------------------------- the customer's machines and people
  const loadCustomer = useCallback((cid, name) => {
    if (!cid && !name) {
      setSeen({ machines: [], incharges: [] });
      setLastVisit(null);
      return;
    }
    API.customerLists(cid, name)
      .then(setSeen)
      .catch(() => setSeen({ machines: [], incharges: [] }));
    API.lastReport(cid, name)
      .then(setLastVisit)
      .catch(() => setLastVisit(null));
  }, []);

  const selectCustomer = useCallback(
    (c) => {
      setCustomer(c);
      setNewAddress(false);
      const a = c.addresses.length === 1 ? c.addresses[0] : null; // several plants: chosen below
      set({ customer_id: c.id || null, customer_name: c.name, ...addrPatch(a), incharge_name: '', incharge_designation: '', incharge_phone: '', machine: '' });
      loadCustomer(c.id, c.name);
    },
    [set, loadCustomer]
  );

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [list, lst] = await Promise.all([API.customers(), API.lists()]);
        if (!alive) return;
        setCustomers(list);
        setLists(lst);
        let base = blankReport();
        if (id) {
          const saved = await API.report(id);
          base = { ...blankReport(), ...saved, materials: saved.materials.map((m) => ({ ...blankMaterial(), ...m, key: newKey() })) };
        } else if (query.copy) {
          // "Continue next day": same team, customer, incharge and machine; what is still pending becomes the complaint
          const src = await API.report(query.copy);
          base = {
            ...base,
            ...Object.fromEntries(
              ['service_person', 'assistants', 'customer_id', 'address_id', 'customer_name', 'address_label', 'address_text', 'gstin', 'incharge_name', 'incharge_designation', 'incharge_phone', 'machine', 'work_type'].map((k) => [k, src[k]])
            ),
            complaint: src.status === 'pending' ? src.pending_work : '',
          };
          if (alive) setCopiedFrom(src);
        }
        if (!alive) return;
        setR(base);
        if (base.customer_name) {
          const c = list.find((x) => (base.customer_id ? x.id === base.customer_id : !x.id && nameKey(x.name) === nameKey(base.customer_name)));
          if (c) setCustomer(c);
          loadCustomer(base.customer_id, base.customer_name);
        }
      } catch (e) {
        if (alive) setError(e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, query.copy, loadCustomer]);

  // the number this report will get (depends on the financial year of the date)
  const date = r?.service_date;
  useEffect(() => {
    if (!r || r.id || !date) return;
    API.nextNumber(date)
      .then((x) => setNextNo(x.sr_no))
      .catch(() => {});
  }, [r?.id, date]); // eslint-disable-line react-hooks/exhaustive-deps

  // checks: shown after the first Save, then updated as fields are corrected
  useEffect(() => {
    if (r && checked) setErrors(byField(validateReport(r)));
  }, [r, checked]);

  // ---------------------------------------------------------------- dropdown lists
  const staff = lists.staff || [];
  const leadChips = useMemo(() => [...staff].filter((p) => p.lead > 0).sort((a, b) => b.lead - a.lead).slice(0, 8), [staff]);
  const assistChips = useMemo(
    () =>
      [...staff]
        .filter((p) => p.assist > 0 && nameKey(p.name) !== nameKey(r?.service_person))
        .sort((a, b) => b.assist - a.assist)
        .slice(0, 12),
    [staff, r?.service_person]
  );

  // incharge people: the Quotation app's contacts of this customer + people met on earlier visits; this plant first
  const incharges = useMemo(() => {
    const out = new Map();
    const label = r?.address_label;
    for (const k of customer?.contacts || [])
      out.set(nameKey(k.name), { id: 'c' + k.id, name: k.name, designation: k.designation || '', phone: k.phone || '', n: 0, here: !!(r?.address_id && k.address_id === r.address_id), saved: true });
    for (const p of seen.incharges) {
      const k = nameKey(p.name);
      const prev = out.get(k);
      if (prev) Object.assign(prev, { n: p.n, here: prev.here || inPlants(p.plants, label), phone: prev.phone || p.phone, designation: prev.designation || p.designation });
      else out.set(k, { id: 'r' + k, name: p.name, designation: p.designation || '', phone: p.phone || '', n: p.n, here: inPlants(p.plants, label) });
    }
    return [...out.values()].sort((a, b) => b.here - a.here || b.n - a.n);
  }, [customer, seen.incharges, r?.address_id, r?.address_label]);

  // machines: this customer's (this plant first), then machine names used at other customers
  const machines = useMemo(() => {
    const label = r?.address_label;
    const mine = seen.machines.map((m) => ({ id: 'm' + m.name, name: m.name, n: m.n, here: inPlants(m.plants, label), mine: true })).sort((a, b) => b.here - a.here || b.n - a.n);
    const keys = new Set(mine.map((m) => nameKey(m.name)));
    const others = (lists.machines || []).filter((m) => !keys.has(nameKey(m.name))).map((m) => ({ id: 'o' + m.name, name: m.name, n: m.n, mine: false }));
    return [...mine, ...others];
  }, [seen.machines, lists.machines, r?.address_label]);

  // ---------------------------------------------------------------- materials (product catalogue of the Quotation app)
  const setMaterial = (key, patch) => setR((prev) => ({ ...prev, materials: prev.materials.map((m) => (m.key === key ? { ...m, ...patch } : m)) }));
  const searchProducts = (key, text) => {
    clearTimeout(searchTimers.current[key]);
    const t = plainText(text).trim();
    if (t.length < 2 || t.length > 80) return;
    searchTimers.current[key] = setTimeout(() => {
      API.products({ q: t, customerId: r?.customer_id, limit: 10 })
        .then((list) => setFound((prev) => ({ ...prev, [key]: list })))
        .catch(() => {});
    }, 250);
  };

  if (error) return <div className="page"><ErrorBox error={error} /></div>;
  if (!r) return <Spinner />;

  const err = (k) => errors[k];
  const matchedCustomer = !customer && r.customer_name.trim() ? customers.find((c) => nameKey(c.name) === nameKey(r.customer_name)) : null;
  const showAddrFields = newAddress || (!customer && r.customer_name.trim() && !matchedCustomer) || (customer && customer.addresses.length === 0);
  const leadKey = nameKey(r.service_person);

  const toggleAssistant = (name) => {
    const k = nameKey(name);
    if (!k || k === leadKey) return;
    set({ assistants: r.assistants.some((a) => nameKey(a) === k) ? r.assistants.filter((a) => nameKey(a) !== k) : [...r.assistants, staffName(name)] });
  };
  const addAssistant = (name) => {
    const n = staffName(name);
    if (n && nameKey(n) !== leadKey && !r.assistants.some((a) => nameKey(a) === nameKey(n))) set({ assistants: [...r.assistants, n] });
    setAssistDraft('');
  };
  const pickLead = (name) => set({ service_person: staffName(name), assistants: r.assistants.filter((a) => nameKey(a) !== nameKey(name)) });
  const pickIncharge = (p) => set({ incharge_name: p.name, incharge_designation: p.designation || r.incharge_designation, incharge_phone: p.phone || r.incharge_phone });

  const repeatLast = () => {
    const l = lastVisit;
    const a = customer?.addresses.find((x) => (l.address_id ? x.id === l.address_id : x.label === l.address_label && x.address === l.address_text));
    set({
      ...(a ? addrPatch(a) : {}),
      machine: l.machine,
      incharge_name: l.incharge_name,
      incharge_designation: l.incharge_designation,
      incharge_phone: l.incharge_phone,
      ...(r.service_person ? {} : { service_person: l.service_person, assistants: l.assistants }),
      ...(l.status === 'pending' && !r.complaint ? { complaint: l.pending_work } : {}),
    });
    setTouched(true);
  };

  const save = async () => {
    // an assistant typed but not added yet is added
    const assistants = assistDraft.trim() ? [...r.assistants, staffName(assistDraft)] : r.assistants;
    const data = { ...r, assistants, materials: r.materials.filter((m) => m.description.trim()) };
    setChecked(true);
    const problems = validateReport(data);
    if (showProblems(problems, toast)) return setErrors(byField(problems));
    setSaving(true);
    try {
      const saved = await API.saveReport(data);
      setTouched(false);
      toast(r.id ? 'Report updated' : `Saved as ${saved.sr_no}`);
      navigate(`/sr/${saved.id}`, { replace: true });
    } catch (e) {
      if (e.field) setErrors({ [e.field]: e.message });
      toast(e.message, 'err', 6000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page page-editor sr-editor" onChangeCapture={() => setTouched(true)} onClickCapture={(e) => e.target.closest('.card button') && setTouched(true)}>
      <div className="page-head">
        <button className="icon-btn" onClick={leave} aria-label="Back">
          <Icon name="back" />
        </button>
        <h1>{r.id ? `Edit ${r.sr_no}` : 'New service report'}</h1>
      </div>
      {copiedFrom && (
        <p className="notice">
          <Icon name="repeat" size={16} />
          <span>
            Continuing <strong>{copiedFrom.sr_no}</strong> of {fmtDate(copiedFrom.service_date)}: same team, customer and machine. Write today's work.
          </span>
        </p>
      )}

      {/* ------------------------------------------------ 1. visit and team */}
      <section className="card step-card step-card-1">
        <StepTitle n={1}>Visit and team</StepTitle>
        <div className="grid-2">
          <Field label="Service date" name="service_date" error={err('service_date')} hint={dayName(r.service_date)}>
            <input type="date" value={r.service_date} max={addDays(todayISO(), 1)} onChange={(e) => set({ service_date: e.target.value })} />
            <span className="quick-days">
              {[
                ['Today', todayISO()],
                ['Yesterday', addDays(todayISO(), -1)],
              ].map(([label, d]) => (
                <button type="button" key={label} className={`hint-chip ${r.service_date === d ? 'on' : ''}`} onClick={() => set({ service_date: d })}>
                  {label}
                </button>
              ))}
            </span>
          </Field>
          <Field label="Report number" hint={r.id ? 'Numbers never change' : 'Given when you save'}>
            <input value={r.sr_no || nextNo || ''} readOnly className="readonly" tabIndex={-1} />
          </Field>
          <Field label="Time in" hint="Optional" name="time_in" error={err('time_in')}>
            <input type="time" value={r.time_in} onChange={(e) => set({ time_in: e.target.value })} />
          </Field>
          <Field label="Time out" hint="Optional" name="time_out" error={err('time_out')}>
            <input type="time" value={r.time_out} onChange={(e) => set({ time_out: e.target.value })} />
          </Field>
        </div>

        <Field label="Service person" name="service_person" error={err('service_person')}>
          <div className="pick-chips" role="group" aria-label="Service person">
            {leadChips.map((p) => (
              <button type="button" key={p.name} className={`fchip ${nameKey(p.name) === leadKey ? 'on' : ''}`} onClick={() => pickLead(p.name)}>
                {nameKey(p.name) === leadKey && <Icon name="check" size={14} />} {p.name}
              </button>
            ))}
          </div>
          <Autocomplete
            value={r.service_person}
            items={staff}
            filter={(p, t) => matches(p.name, t)}
            showOnFocus={false}
            maxItems={20}
            placeholder="Or type a name (a new name is added to the list)"
            onChange={(v) => set({ service_person: v.toUpperCase() })}
            onSelect={(p) => pickLead(p.name)}
            renderItem={(p) => <div className="ac-title">{p.name}</div>}
          />
        </Field>

        <div className="field" data-field="assistants">
          <span className="field-label">
            Assistants <em>(tap to add, in order)</em>
          </span>
          {r.assistants.length > 0 && (
            <ol className="assist-list">
              {r.assistants.map((a, i) => (
                <li key={a}>
                  <span className="muted small">Assist {i + 1}</span>
                  <strong>{a}</strong>
                  <button type="button" className="icon-btn" aria-label={`Remove ${a}`} onClick={() => toggleAssistant(a)}>
                    <Icon name="x" size={16} />
                  </button>
                </li>
              ))}
            </ol>
          )}
          <div className="pick-chips" role="group" aria-label="Assistants">
            {assistChips
              .filter((p) => !r.assistants.some((a) => nameKey(a) === nameKey(p.name)))
              .map((p) => (
                <button type="button" key={p.name} className="fchip" onClick={() => toggleAssistant(p.name)}>
                  <Icon name="plus" size={14} /> {p.name}
                </button>
              ))}
          </div>
          <div className="row gap add-assist">
            <Autocomplete
              value={assistDraft}
              items={staff.filter((p) => nameKey(p.name) !== leadKey && !r.assistants.some((a) => nameKey(a) === nameKey(p.name)))}
              filter={(p, t) => matches(p.name, t)}
              showOnFocus={false}
              maxItems={20}
              placeholder="Another assistant…"
              onChange={(v) => setAssistDraft(v.toUpperCase())}
              onSelect={(p) => addAssistant(p.name)}
              renderItem={(p) => <div className="ac-title">{p.name}</div>}
            />
            <button type="button" className="btn" disabled={!assistDraft.trim()} onClick={() => addAssistant(assistDraft)}>
              <Icon name="plus" size={16} /> Add
            </button>
          </div>
          {err('assistants') && <span className="field-error">{err('assistants')}</span>}
        </div>
      </section>

      {/* ------------------------------------------------ 2. customer */}
      <section className="card step-card step-card-2">
        <StepTitle n={2}>Customer</StepTitle>
        <Field label="Customer company" name="customer_name" error={err('customer_name')}>
          <Autocomplete
            value={r.customer_name}
            placeholder="Start typing… e.g. Devi Polymers"
            items={rankCustomers(customers, r.customer_name)}
            filter={(c, t) => matches(c.name + ' ' + c.addresses.map((a) => a.label + ' ' + a.address).join(' '), t)}
            showOnFocus={false}
            maxItems={10}
            onChange={(text) => {
              set({ customer_name: text, customer_id: null, address_id: null });
              if (customer) setCustomer(null);
            }}
            onSelect={selectCustomer}
            renderItem={(c) => (
              <div>
                <div className="ac-title">{c.name}</div>
                <div className="ac-sub">
                  {c.addresses.length > 1 ? `${c.addresses.length} plants` : firstLine((c.addresses[0]?.label ? c.addresses[0].label + ' · ' : '') + (c.addresses[0]?.address || ''), 60)}
                  {c.sr_count ? ` · ${c.sr_count} visit${c.sr_count > 1 ? 's' : ''}` : ''}
                  {c.typed ? ' · not in the Quotation app yet' : ''}
                </div>
              </div>
            )}
            autoFocus={!r.id && !r.customer_name && !query.copy}
          />
        </Field>
        {matchedCustomer && (
          <button type="button" className="notice notice-btn" onClick={() => selectCustomer(matchedCustomer)}>
            <Icon name="users" size={16} /> “{matchedCustomer.name}” is already in the list — tap to use its plants and people
          </button>
        )}
        {!customer && r.customer_name.trim() && !matchedCustomer && (
          <p className="notice">
            <Icon name="star" size={16} /> New customer — it is offered in this list from now on, and added to the Quotation app when a quotation is made.
          </p>
        )}

        {customer && customer.addresses.length > 0 && (
          <>
            <span className="field-label">Plant / unit {customer.addresses.length > 1 && <em>(choose one)</em>}</span>
            <div className="choice-list">
              {customer.addresses.map((a, i) => (
                <button
                  type="button"
                  key={a.id || a.key || i}
                  className={`choice ${!newAddress && sameAddr(a, r) ? 'selected' : ''}`}
                  onClick={() => {
                    setNewAddress(false);
                    set(addrPatch(a));
                  }}
                >
                  <span className="radio" aria-hidden="true" />
                  <span className="choice-body">
                    <strong>{plantName(a)}</strong>
                    <span className="pre">{firstLine(a.address.replace(/\n/g, ', '), 110)}</span>
                  </span>
                </button>
              ))}
              <button
                type="button"
                className={`choice choice-add ${newAddress ? 'selected' : ''}`}
                onClick={() => {
                  setNewAddress(true);
                  set(addrPatch(null));
                }}
              >
                <Icon name="plus" size={18} /> New plant / address
              </button>
            </div>
          </>
        )}
        {showAddrFields && (
          <div className="grid-2">
            <Field label="Plant / unit" hint="Optional" name="address_label" error={err('address_label')}>
              <input value={r.address_label} onChange={(e) => set({ address_label: e.target.value })} placeholder="e.g. Padi Plant" />
            </Field>
            <Field label="Address" hint="Optional" name="address_text" error={err('address_text')}>
              <textarea rows={2} value={r.address_text} onChange={(e) => set({ address_text: e.target.value })} placeholder="Area, City" />
            </Field>
          </div>
        )}

        {lastVisit && !r.id && (
          <button type="button" className="notice notice-btn last-visit" onClick={repeatLast}>
            <Icon name="repeat" size={16} />
            <span>
              Last visit {fmtDate(lastVisit.service_date)} ({lastVisit.sr_no}){lastVisit.address_label ? ` at ${lastVisit.address_label}` : ''}: {lastVisit.machine || 'machine not noted'}
              {lastVisit.incharge_name ? `, ${lastVisit.incharge_name}` : ''}
              {lastVisit.status === 'pending' ? ' — work was pending' : ''}. <u>Tap to use the same</u>
            </span>
          </button>
        )}

        <Field label="Incharge person" name="incharge_name" error={err('incharge_name')}>
          {incharges.length > 0 && (
            <div className="pick-chips" role="group" aria-label="Incharge person">
              {incharges.slice(0, 8).map((p) => (
                <button type="button" key={p.id} className={`fchip ${nameKey(p.name) === nameKey(r.incharge_name) ? 'on' : ''}`} onClick={() => pickIncharge(p)}>
                  {p.name}
                  {p.designation ? <small>{firstLine(p.designation, 24)}</small> : null}
                </button>
              ))}
            </div>
          )}
          <Autocomplete
            value={r.incharge_name}
            items={incharges}
            filter={(p, t) => matches(p.name + ' ' + p.designation, t)}
            showOnFocus={incharges.length > 8}
            maxItems={20}
            placeholder={incharges.length ? 'Or type a name' : 'Name of the customer’s incharge person'}
            onChange={(v) => set({ incharge_name: v })}
            onSelect={pickIncharge}
            renderItem={(p) => (
              <div>
                <div className="ac-title">{p.name}</div>
                <div className="ac-sub">{[p.designation, p.phone, p.n ? `${p.n} visit${p.n > 1 ? 's' : ''}` : 'saved contact'].filter(Boolean).join(' · ')}</div>
              </div>
            )}
          />
        </Field>
        <details className="more-fields" open={!!(r.incharge_designation || r.incharge_phone)}>
          <summary>Designation and phone (optional)</summary>
          <div className="grid-2">
            <Field label="Designation" name="incharge_designation" error={err('incharge_designation')}>
              <input value={r.incharge_designation} onChange={(e) => set({ incharge_designation: e.target.value })} placeholder="e.g. Maintenance Manager" />
            </Field>
            <Field label="Phone" name="incharge_phone" error={err('incharge_phone')}>
              <input type="tel" inputMode="tel" value={r.incharge_phone} onChange={(e) => set({ incharge_phone: e.target.value })} placeholder="98xxxxxxxx" />
            </Field>
          </div>
        </details>
      </section>

      {/* ------------------------------------------------ 3. work */}
      <section className="card step-card step-card-3">
        <StepTitle n={3}>Machine and work</StepTitle>
        <Field label="Machine details" name="machine" error={err('machine')}>
          {machines.some((m) => m.mine) && (
            <div className="pick-chips" role="group" aria-label="Machines at this customer">
              {machines
                .filter((m) => m.mine)
                .slice(0, 10)
                .map((m) => (
                  <button type="button" key={m.id} className={`fchip ${nameKey(m.name) === nameKey(r.machine) ? 'on' : ''}`} onClick={() => set({ machine: m.name })}>
                    {m.name}
                    <small>{m.n}×</small>
                  </button>
                ))}
            </div>
          )}
          <Autocomplete
            value={r.machine}
            items={machines}
            filter={(m, t) => matches(m.name, t)}
            showOnFocus={false}
            maxItems={15}
            placeholder="e.g. 400 TON PRESS, POWERPACK"
            onChange={(v) => set({ machine: v.toUpperCase() })}
            onSelect={(m) => set({ machine: m.name })}
            renderItem={(m) => (
              <div>
                <div className="ac-title">{m.name}</div>
                <div className="ac-sub">{m.mine ? `At this customer · ${m.n} visit${m.n > 1 ? 's' : ''}` : 'Used at other customers'}</div>
              </div>
            )}
          />
        </Field>

        <Field label="Type of work" hint="Optional" name="work_type" error={err('work_type')}>
          <div className="pick-chips" role="group" aria-label="Type of work">
            {(lists.workTypes || []).slice(0, 14).map((w) => (
              <button type="button" key={w} className={`fchip ${nameKey(w) === nameKey(r.work_type) ? 'on' : ''}`} onClick={() => set({ work_type: nameKey(w) === nameKey(r.work_type) ? '' : w })}>
                {w}
              </button>
            ))}
          </div>
          <Autocomplete
            value={r.work_type}
            items={(lists.workTypes || []).map((w) => ({ id: w, w }))}
            filter={(x, t) => matches(x.w, t)}
            showOnFocus={false}
            placeholder="Or type another"
            onChange={(v) => set({ work_type: v })}
            onSelect={(x) => set({ work_type: x.w })}
            renderItem={(x) => <div className="ac-title">{x.w}</div>}
          />
        </Field>

        <Field label="Complaint" hint="The problem reported by the customer" name="complaint" error={err('complaint')}>
          <textarea rows={2} value={r.complaint} onChange={(e) => set({ complaint: e.target.value })} placeholder="e.g. Press down problem, oil leak in main cylinder" />
        </Field>
        <Field label="Cause" hint="What was found to be the cause (optional)" name="cause" error={err('cause')}>
          <textarea rows={2} value={r.cause} onChange={(e) => set({ cause: e.target.value })} placeholder="e.g. Main cylinder seal kit damaged, CVC valve stuck" />
        </Field>
        <Field label="Solution / work done" name="work_done" error={err('work_done')}>
          <textarea rows={4} value={r.work_done} onChange={(e) => set({ work_done: e.target.value })} placeholder="e.g. Cylinder leak arrested, pipeline leak arrested, guide piece welded" />
        </Field>

        <span className="field-label">Status</span>
        <div className="seg" role="radiogroup" aria-label="Status" data-field="status">
          {STATUSES.map((st) => (
            <button type="button" key={st.id} role="radio" aria-checked={r.status === st.id} className={`seg-btn seg-${st.tone} ${r.status === st.id ? 'on' : ''}`} onClick={() => set({ status: st.id })}>
              <Icon name={st.id === 'done' ? 'checkCircle' : 'clock'} size={16} /> {st.label}
            </button>
          ))}
        </div>
        {r.status === 'pending' && (
          <Field label="What is still pending" name="pending_work" error={err('pending_work')}>
            <textarea rows={2} value={r.pending_work} onChange={(e) => set({ pending_work: e.target.value })} placeholder="e.g. Stopper 4 nos to be welded and fitted, PLC work pending" />
          </Field>
        )}
        <Field label="Remarks" hint="Optional" name="remarks" error={err('remarks')}>
          <input value={r.remarks} onChange={(e) => set({ remarks: e.target.value })} placeholder="e.g. Project work, chargeable" />
        </Field>
      </section>

      {/* ------------------------------------------------ 4. materials */}
      <section className="card step-card step-card-4">
        <StepTitle n={4}>Materials needed</StepTitle>
        <p className="muted small">Optional. Spares go onto the quotation; our tools and pumps taken for a trial go onto a returnable DC (Raise DC on the saved report).</p>
        {err('materials') && <p className="field-error">{err('materials')}</p>}
        {r.materials.map((m, i) => (
          <div className="item-card sr-material" key={m.key} data-field={`materials.${m.key}.description`}>
            <div className="item-head">
              <span className="item-no">{i + 1}</span>
              {m.product_id ? <span className="link-tag">From the product list</span> : null}
              <button type="button" className="icon-btn" aria-label="Remove material" onClick={() => set({ materials: r.materials.filter((x) => x.key !== m.key) })}>
                <Icon name="trash" size={18} />
              </button>
            </div>
            <Field label="Material / spare" error={err(`materials.${m.key}.description`)}>
              <Autocomplete
                value={m.description}
                multiline
                rows={2}
                items={found[m.key] || []}
                filter={() => true}
                showOnFocus
                placeholder="Type to search the product list, e.g. vane pump"
                onChange={(v) => {
                  setMaterial(m.key, { description: v, product_id: null });
                  searchProducts(m.key, v);
                }}
                onSelect={(p) => setMaterial(m.key, { product_id: p.id, description: p.description || p.name, code_type: p.code_type === 'SAC' ? 'SAC' : 'HSN', code: p.code || '', unit: p.unit || 'No' })}
                renderItem={(p) => (
                  <div>
                    <div className="ac-title">{firstLine(p.name || p.description, 70)}</div>
                    <div className="ac-sub">{[p.code && `${p.code_type} ${p.code}`, p.unit, p.used_count ? `quoted ${p.used_count}×` : ''].filter(Boolean).join(' · ')}</div>
                  </div>
                )}
              />
            </Field>
            <div className="seg mat-kind" role="radiogroup" aria-label="Type">
              {MATERIAL_KINDS.map((k) => (
                <button type="button" key={k.id} role="radio" aria-checked={(m.kind || 'spare') === k.id} className={(m.kind || 'spare') === k.id ? 'on' : ''} onClick={() => setMaterial(m.key, { kind: k.id })}>
                  {k.label}
                </button>
              ))}
            </div>
            <div className="grid-2 sr-qty">
              <Field label="Quantity" error={err(`materials.${m.key}.qty`)}>
                <input type="number" inputMode="decimal" min="0" step="any" value={m.qty} onChange={(e) => setMaterial(m.key, { qty: e.target.value })} />
              </Field>
              <Field label="Unit" error={err(`materials.${m.key}.unit`)}>
                <input value={m.unit} onChange={(e) => setMaterial(m.key, { unit: e.target.value })} list="sr-units" />
              </Field>
            </div>
          </div>
        ))}
        <datalist id="sr-units">
          {['No', 'Nos', 'Set', 'Ltr', 'Kg', 'Mtr', 'Pair', 'Lot'].map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        <div className="row gap wrap add-materials">
          <button type="button" className="btn add-item" onClick={() => set({ materials: [...r.materials, blankMaterial('spare')] })}>
            <Icon name="plus" size={18} /> Spare / material
          </button>
          <button type="button" className="btn add-item" onClick={() => set({ materials: [...r.materials, blankMaterial('tool')] })}>
            <Icon name="tool" size={18} /> Our tool
          </button>
          <button type="button" className="btn add-item" onClick={() => set({ materials: [...r.materials, blankMaterial('trial')] })}>
            <Icon name="repeat" size={18} /> Pump / item for trial
          </button>
        </div>
      </section>

      <div className="savebar">
        <div className="savebar-total">
          <small>
            {[r.service_person, ...r.assistants].filter(Boolean).join(', ') || 'No team yet'}
          </small>
          <strong>{r.customer_name || 'New report'}</strong>
        </div>
        <button className="btn btn-primary btn-lg" onClick={save} disabled={saving}>
          <Icon name="save" size={18} /> {saving ? 'Saving…' : r.id ? 'Save changes' : 'Save report'}
        </button>
      </div>
    </div>
  );
}
