import { useEffect, useMemo, useState } from 'react';
import { API, peek } from '../api.js';
import { navigate, goBack } from '../App.jsx';
import { useBackHandler } from '../lib/native.js';
import { Icon, Field, Autocomplete, matches, useToast, Spinner, ErrorBox, StepTitle, showProblems } from '../components/ui.jsx';
import { validateDay, byField } from '../lib/validate.js';
import { fmtDate, todayISO } from '../lib/format.js';
import { addDays } from '../lib/calc.js';
import { nameKey, staffName, dayName, allDays } from '../lib/sr.js';

/**
 * One more day of work on the same job (#/sr/:id/day), or a later day changed (#/sr/:id/day/:n).
 * The job stays ONE report: it is "Work pending" until a day is saved as completed.
 */
export default function DayEditor({ id, n }) {
  const toast = useToast();
  const dayNo = Number(n) || 0;
  const [r, setR] = useState(null);
  const [d, setD] = useState(null);
  const [lists, setLists] = useState(() => peek('/lists') || { staff: [] });
  const [assistDraft, setAssistDraft] = useState('');
  const [error, setError] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState('');
  const [touched, setTouched] = useState(false);
  useBackHandler(() => (!touched || window.confirm('Leave without saving this day?')) && goBack(), touched && !saving, 0);

  useEffect(() => {
    let alive = true;
    Promise.all([API.report(id), API.lists()])
      .then(([rep, lst]) => {
        if (!alive) return;
        setR(rep);
        setLists(lst);
        const days = allDays(rep);
        if (dayNo) {
          const x = rep.days[dayNo - 2];
          if (!x) throw new Error('This day was not found');
          setD({ ...x, status: rep.status, pending_work: rep.pending_work });
        } else {
          // the same team as the last day; today (or the day after the last day, if that is later)
          const lastDay = days[days.length - 1];
          const next = lastDay.date >= todayISO() ? addDays(lastDay.date, 1) : todayISO();
          setD({ date: next, service_person: lastDay.service_person, assistants: [...(lastDay.assistants || [])], time_in: '', time_out: '', work_done: '', status: 'done', pending_work: rep.pending_work || '' });
        }
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [id, dayNo]);

  const staff = lists.staff || [];
  const leadKey = nameKey(d?.service_person);
  const leadChips = useMemo(() => [...staff].filter((p) => p.lead > 0).sort((a, b) => b.lead - a.lead).slice(0, 8), [staff]);
  const assistChips = useMemo(() => [...staff].filter((p) => p.assist > 0 && nameKey(p.name) !== leadKey).sort((a, b) => b.assist - a.assist).slice(0, 12), [staff, leadKey]);

  if (error) return <div className="page"><ErrorBox error={error} /></div>;
  if (!r || !d) return <Spinner />;
  const set = (patch) => {
    setTouched(true);
    setD((prev) => ({ ...prev, ...patch }));
  };
  const err = (k) => errors[k];
  const pickLead = (name) => set({ service_person: staffName(name), assistants: d.assistants.filter((a) => nameKey(a) !== nameKey(name)) });
  const toggleAssistant = (name) => {
    const k = nameKey(name);
    if (!k || k === leadKey) return;
    set({ assistants: d.assistants.some((a) => nameKey(a) === k) ? d.assistants.filter((a) => nameKey(a) !== k) : [...d.assistants, staffName(name)] });
  };
  const addAssistant = (name) => {
    if (staffName(name)) toggleAssistant(name);
    setAssistDraft('');
  };
  const earlier = allDays(r).filter((x) => x.day !== dayNo);

  const save = async (status) => {
    const assistants = assistDraft.trim() ? [...d.assistants, staffName(assistDraft)] : d.assistants;
    const data = { ...d, assistants, status };
    const problems = validateDay(data, r);
    if (showProblems(problems, toast)) return setErrors(byField(problems));
    setSaving(status);
    try {
      await (dayNo ? API.saveDay(r.id, dayNo, data) : API.addDay(r.id, data));
      setTouched(false);
      toast(status === 'done' ? `${r.sr_no} completed` : `Day saved – ${r.sr_no} is still pending`);
      navigate(`/sr/${r.id}`, { replace: true });
    } catch (e) {
      if (e.field) setErrors({ [e.field]: e.message });
      toast(e.message, 'err', 6000);
    } finally {
      setSaving('');
    }
  };

  return (
    <div className="page page-editor sr-editor">
      <div className="page-head">
        <button className="icon-btn" onClick={() => (!touched || window.confirm('Leave without saving this day?')) && goBack()} aria-label="Back">
          <Icon name="back" />
        </button>
        <h1>{dayNo ? `Day ${dayNo} of ${r.sr_no}` : `Next day of ${r.sr_no}`}</h1>
      </div>

      <section className="card">
        <div className="li-title">
          {r.customer_name}
          {r.address_label ? <span className="muted"> · {r.address_label}</span> : null}
        </div>
        <p className="muted small">
          {[r.machine, r.complaint && `Complaint: ${r.complaint}`].filter(Boolean).join(' · ')}
        </p>
        <ol className="day-log">
          {earlier.map((x) => (
            <li key={x.day}>
              <strong>
                Day {x.day} · {fmtDate(x.date)} {dayName(x.date)}
              </strong>
              <span className="muted small"> · {[x.service_person, ...(x.assistants || [])].join(', ')}</span>
              <div className="small">{x.work_done}</div>
            </li>
          ))}
        </ol>
        {r.status === 'pending' && r.pending_work && (
          <p className="notice">
            <Icon name="clock" size={16} /> <span>Pending: {r.pending_work}</span>
          </p>
        )}
      </section>

      <section className="card step-card step-card-1">
        <StepTitle n={1}>Day and team</StepTitle>
        <div className="grid-2">
          <Field label="Date" name="date" error={err('date')} hint={dayName(d.date)}>
            <input type="date" value={d.date} min={r.service_date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <div className="grid-2">
            <Field label="Time in" hint="Optional" name="time_in" error={err('time_in')}>
              <input type="time" value={d.time_in} onChange={(e) => set({ time_in: e.target.value })} />
            </Field>
            <Field label="Time out" hint="Optional" name="time_out" error={err('time_out')}>
              <input type="time" value={d.time_out} onChange={(e) => set({ time_out: e.target.value })} />
            </Field>
          </div>
        </div>
        <Field label="Service person" name="service_person" error={err('service_person')}>
          <div className="pick-chips">
            {leadChips.map((p) => (
              <button type="button" key={p.name} className={`fchip ${nameKey(p.name) === leadKey ? 'on' : ''}`} onClick={() => pickLead(p.name)}>
                {p.name}
              </button>
            ))}
          </div>
          <Autocomplete
            value={d.service_person}
            items={staff}
            filter={(p, t) => matches(p.name, t)}
            showOnFocus={false}
            maxItems={20}
            placeholder="Or type a name"
            onChange={(v) => set({ service_person: v.toUpperCase() })}
            onSelect={(p) => pickLead(p.name)}
            renderItem={(p) => <div className="ac-title">{p.name}</div>}
          />
        </Field>
        <div className="field">
          <span className="field-label">Assistants</span>
          {d.assistants.length > 0 && (
            <ol className="assist-list">
              {d.assistants.map((a, i) => (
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
          <div className="pick-chips">
            {assistChips
              .filter((p) => !d.assistants.some((a) => nameKey(a) === nameKey(p.name)))
              .map((p) => (
                <button type="button" key={p.name} className="fchip" onClick={() => toggleAssistant(p.name)}>
                  <Icon name="plus" size={14} /> {p.name}
                </button>
              ))}
          </div>
          <div className="row gap add-assist">
            <Autocomplete
              value={assistDraft}
              items={staff.filter((p) => nameKey(p.name) !== leadKey)}
              filter={(p, t) => matches(p.name, t)}
              showOnFocus={false}
              placeholder="Another assistant…"
              onChange={(v) => setAssistDraft(v.toUpperCase())}
              onSelect={(p) => addAssistant(p.name)}
              renderItem={(p) => <div className="ac-title">{p.name}</div>}
            />
            <button type="button" className="btn" disabled={!assistDraft.trim()} onClick={() => addAssistant(assistDraft)}>
              <Icon name="plus" size={16} /> Add
            </button>
          </div>
        </div>
      </section>

      <section className="card step-card step-card-3">
        <StepTitle n={2}>Work done this day</StepTitle>
        <Field label="Work done" name="work_done" error={err('work_done')}>
          <textarea rows={4} value={d.work_done} onChange={(e) => set({ work_done: e.target.value })} placeholder="e.g. Seal kit fitted, pressure setting done, trial run OK" />
        </Field>
        <Field label="If still pending: what is left" hint="Needed only for “still pending”" name="pending_work" error={err('pending_work')}>
          <textarea rows={2} value={d.pending_work} onChange={(e) => set({ pending_work: e.target.value })} placeholder="e.g. PLC programming pending" />
        </Field>
      </section>

      <div className="savebar">
        <button className="btn btn-lg" onClick={() => save('pending')} disabled={!!saving}>
          <Icon name="clock" size={18} /> {saving === 'pending' ? 'Saving…' : 'Save – still pending'}
        </button>
        <button className="btn btn-primary btn-lg" onClick={() => save('done')} disabled={!!saving}>
          <Icon name="checkCircle" size={18} /> {saving === 'done' ? 'Saving…' : 'Save – completed'}
        </button>
      </div>
    </div>
  );
}
