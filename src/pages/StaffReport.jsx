import { useMemo, useState } from 'react';
import { API, peek } from '../api.js';
import { useSettings, navigate } from '../App.jsx';
import { Icon, Spinner, ErrorBox, useAsync, useToast, Field, Empty } from '../components/ui.jsx';
import { fmtDate, todayISO, firstLine } from '../lib/format.js';
import { validDate } from '../lib/validate.js';
import { periods, personSummary, staffSummary } from '../lib/staffReport.js';
import { nameKey } from '../lib/sr.js';
import { loadPdf, showPdf, pdfName } from '../pdf/load.js';

/**
 * Staff service report: what one person did in a period, or the whole team's register.
 * The period and person are kept in the address (#/staff?name=…&from=…&to=…), so the screen can be bookmarked.
 */
export default function StaffReport({ query = {} }) {
  const { settings } = useSettings();
  const toast = useToast();
  const today = todayISO();
  const presets = useMemo(() => periods(today), [today]);
  const from = validDate(query.from) ? query.from : presets[2].from; // default: last 15 days
  const to = validDate(query.to) ? query.to : today;
  const name = query.name || '';
  const go = (patch) => {
    const next = { name, from, to, ...patch };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v)).toString();
    navigate(`/staff?${qs}`, { replace: true });
  };

  const { data: reports, error, loading, reload } = useAsync(() => API.range(from, to), [from, to], peek(`/reports/range?from=${from}&to=${to}`));
  const { data: lists } = useAsync(() => API.lists(), [], peek('/lists'));
  const team = useMemo(() => (reports ? staffSummary(reports, from, to) : []), [reports, from, to]);
  const person = useMemo(() => (reports && name ? personSummary(reports, name, from, to) : null), [reports, name, from, to]);
  const [busy, setBusy] = useState('');

  const pdf = async (how) => {
    setBusy(how);
    try {
      const m = await loadPdf();
      const period = { from, to };
      const blob = name ? m.staffPdf(name, reports, period, settings) : m.teamPdf(reports, period, settings);
      await showPdf(blob, pdfName(name ? `Staff Service Report ${name}` : 'Team work register', from, 'to', to), how);
    } catch (e) {
      toast(e.message || 'Could not make the PDF', 'err');
    } finally {
      setBusy('');
    }
  };

  const activePreset = presets.find((p) => p.from === from && p.to === to)?.id;
  // staff chips: those who worked in the period first, then everyone else in the list
  const chips = useMemo(() => {
    const worked = team.map((x) => x.name);
    const others = (lists?.staff || []).map((p) => p.name).filter((n) => !worked.some((w) => nameKey(w) === nameKey(n)));
    return [...worked, ...others.slice(0, 12)];
  }, [team, lists]);

  return (
    <div className="page staff-page">
      <div className="page-head">
        <h1>Staff service report</h1>
        <span className="muted small head-note">Summary of service work from the reports</span>
      </div>

      <section className="card">
        <span className="field-label">Period</span>
        <div className="pick-chips">
          {presets.map((p) => (
            <button type="button" key={p.id} className={`fchip ${activePreset === p.id ? 'on' : ''}`} onClick={() => go({ from: p.from, to: p.to })}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="grid-2">
          <Field label="From">
            <input type="date" value={from} max={to} onChange={(e) => validDate(e.target.value) && go({ from: e.target.value })} />
          </Field>
          <Field label="To">
            <input type="date" value={to} min={from} onChange={(e) => validDate(e.target.value) && go({ to: e.target.value })} />
          </Field>
        </div>
        <span className="field-label">Person</span>
        <div className="pick-chips">
          <button type="button" className={`fchip ${!name ? 'on' : ''}`} onClick={() => go({ name: '' })}>
            <Icon name="users" size={14} /> Everyone
          </button>
          {chips.map((n) => (
            <button type="button" key={n} className={`fchip ${nameKey(n) === nameKey(name) ? 'on' : ''}`} onClick={() => go({ name: n })}>
              {n}
            </button>
          ))}
        </div>
      </section>

      <ErrorBox error={error} onRetry={reload} />
      {loading && !reports && <Spinner />}

      {reports && (
        <div className="action-row">
          <button className="btn btn-primary" onClick={() => pdf('open')} disabled={!!busy}>
            <Icon name="eye" size={18} /> {busy === 'open' ? 'Opening…' : name ? `View ${name}’s report (PDF)` : 'View team register (PDF)'}
          </button>
          <button className="btn" onClick={() => pdf('print')} disabled={!!busy}>
            <Icon name="printer" size={18} /> {busy === 'print' ? 'Making PDF…' : 'Print'}
          </button>
          <button className="btn" onClick={() => pdf('download')} disabled={!!busy}>
            <Icon name="download" size={18} /> Download
          </button>
          <button className="btn" onClick={() => pdf('share')} disabled={!!busy}>
            <Icon name="whatsapp" size={18} /> Share
          </button>
        </div>
      )}

      {reports && !name && <TeamTable team={team} from={from} to={to} onPick={(n) => go({ name: n })} />}
      {person && <PersonView s={person} />}
    </div>
  );
}

function TeamTable({ team, from, to, onPick }) {
  if (!team.length) return <Empty icon="users" title={`No service reports from ${fmtDate(from)} to ${fmtDate(to)}`} />;
  return (
    <section className="card">
      <h2 className="card-title">
        Everyone · {fmtDate(from)} to {fmtDate(to)}
      </h2>
      <div className="table-scroll">
        <table className="sr-table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="num">Days worked</th>
              <th className="num">Visits</th>
              <th className="num">As service person</th>
              <th className="num">As assistant</th>
              <th className="num">Sundays</th>
            </tr>
          </thead>
          <tbody>
            {team.map((p) => (
              <tr key={p.name} onClick={() => onPick(p.name)} className="clickable">
                <td>
                  <strong>{p.name}</strong>
                </td>
                <td className="num strong-ok">{p.worked}</td>
                <td className="num">{p.visits}</td>
                <td className="num">{p.lead}</td>
                <td className="num">{p.assist}</td>
                <td className="num">{p.sundaysWorked}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Tap a name for the detailed report.</p>
    </section>
  );
}

function PersonView({ s }) {
  const tiles = [
    [s.worked, `Days worked (of ${s.totalDays})`, 'ok'],
    [s.visits.length, 'Service visits', 'muted'],
    [s.lead, 'As service person', 'muted'],
    [s.assist, 'As assistant', 'muted'],
    [s.sundaysWorked, 'Sundays worked', 'info'],
    [s.customers.length, 'Customers visited', 'muted'],
  ];
  return (
    <>
      <div className="tiles tiles-6">
        {tiles.map(([v, label, tone]) => (
          <div key={label} className={`tile tile-${tone}`}>
            <span className="tile-value">{v}</span>
            <span className="tile-label">{label}</span>
          </div>
        ))}
      </div>

      <section className="card">
        <h2 className="card-title">Day register</h2>
        <div className="day-grid">
          {s.days.map((d) => (
            <div key={d.date} className={`day-cell ${d.visits.length ? 'is-worked' : d.sunday ? 'is-sunday' : 'is-none'}`} title={d.visits.map((v) => v.customer_name).join(', ')}>
              <small>
                {Number(d.date.slice(8))} {d.day.slice(0, 2)}
              </small>
              <strong>{d.visits.length || (d.sunday ? 'SUN' : '')}</strong>
            </div>
          ))}
        </div>
        <p className="muted small">Green: service work that day (number of visits) · Grey: Sunday.</p>
      </section>

      {s.visits.length > 0 && (
        <div className="grid-2 staff-lists">
          <section className="card">
            <h2 className="card-title">Customers visited ({s.customers.length})</h2>
            <ul className="count-list">
              {s.customers.map((c) => (
                <li key={c.name}>
                  <span>{c.name}</span>
                  <strong>{c.n}</strong>
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <h2 className="card-title">Worked with ({s.colleagues.length})</h2>
            <ul className="count-list">
              {s.colleagues.map((c) => (
                <li key={c.name}>
                  <span>{c.name}</span>
                  <strong>{c.n}</strong>
                </li>
              ))}
              {!s.colleagues.length && <li className="muted">Alone on every visit</li>}
            </ul>
          </section>
        </div>
      )}

      <section className="card">
        <h2 className="card-title">Service visits ({s.visits.length})</h2>
        {!s.visits.length && <p className="muted">No service reports for {s.name} in this period.</p>}
        <ul className="list">
          {s.visits.map((r) => (
            <li key={r.id}>
              <a href={`#/sr/${r.id}`} className="list-item sr-row">
                <div className="li-main">
                  <div className="li-top">
                    <div className="li-title">
                      {r.customer_name}
                      {r.address_label ? <span className="muted"> · {r.address_label}</span> : null}
                    </div>
                    <span className={`badge ${r.role === 'lead' ? 'badge-info' : 'badge-muted'}`}>{r.role === 'lead' ? 'Service person' : 'Assistant'}</span>
                  </div>
                  <div className="li-sub">
                    {r.machine && <strong className="sr-machine">{r.machine} — </strong>}
                    {firstLine(r.work_done || r.complaint, 110)}
                  </div>
                  <div className="li-meta">
                    <span className="quote-no">{r.sr_no}</span>
                    <span>
                      <Icon name="calendar" size={13} /> {fmtDate(r.service_date)} {r.day}
                    </span>
                    <span>
                      <Icon name="users" size={13} /> {[r.service_person, ...r.assistants].join(', ')}
                    </span>
                    {r.status === 'pending' && <span className="danger-text">Work pending</span>}
                  </div>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
