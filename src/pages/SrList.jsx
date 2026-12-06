import { useEffect, useState } from 'react';
import { API, peek, listPath } from '../api.js';
import { navigate } from '../App.jsx';
import { Icon, Empty, Spinner, ErrorBox, useAsync, Badge, Autocomplete, matches } from '../components/ui.jsx';
import { fmtDate, firstLine } from '../lib/format.js';
import { statusOf } from '../lib/sr.js';

const FILTERS = [
  { id: '', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'month', label: 'This month' },
  { id: 'pending', label: 'Work pending' },
];

export default function SrList({ query = {} }) {
  const [filter, setFilter] = useState(FILTERS.some((f) => f.id === query.filter) ? query.filter : '');
  const [staff, setStaff] = useState(query.staff || '');
  const [staffText, setStaffText] = useState(query.staff || '');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const opts = { q: debounced, filter, staff };
  const { data, loading, error, reload } = useAsync(() => API.reports(opts), [debounced, filter, staff], peek(listPath(opts)));
  const { data: sum } = useAsync(() => API.summary(), [], peek('/reports/summary'));
  const { data: lists } = useAsync(() => API.lists(), [], peek('/lists'));

  const keep = (f, st) => {
    const qs = [f && `filter=${f}`, st && `staff=${encodeURIComponent(st)}`].filter(Boolean).join('&');
    navigate(qs ? `/?${qs}` : '/', { replace: true }); // "back" from a report returns to the same list
  };
  const pick = (id) => {
    const next = filter === id ? '' : id;
    setFilter(next);
    keep(next, staff);
  };
  const pickStaff = (name) => {
    setStaff(name);
    setStaffText(name);
    keep(filter, name);
  };

  const tiles = [
    { id: 'today', icon: 'calendar', label: 'Visits today', value: sum?.today ?? '–', tone: 'info' },
    { id: 'month', icon: 'list', label: 'This month', value: sum?.month ?? '–', tone: 'muted' },
    { id: 'pending', icon: 'alert', label: 'Work pending', value: sum?.pending ?? '–', tone: sum?.pending ? 'warn' : 'ok' },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h1>Service Reports</h1>
        {sum && <span className="muted small head-note">{sum.total} in all</span>}
      </div>
      <a href="#/sr/new" className="fab" aria-label="New service report">
        <Icon name="plus" size={22} /> New report
      </a>

      <div className="tiles tiles-3">
        {tiles.map((t) => (
          <button key={t.id} type="button" className={`tile tile-${t.tone} ${filter === t.id ? 'on' : ''}`} onClick={() => pick(t.id)} aria-pressed={filter === t.id}>
            <span className="tile-icon">
              <Icon name={t.icon} size={18} />
            </span>
            <span className="tile-value">{t.value}</span>
            <span className="tile-label">{t.label}</span>
          </button>
        ))}
      </div>

      <div className="search">
        <Icon name="search" size={18} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, machine, work done, SR no…" aria-label="Search reports" />
      </div>
      <div className="sr-filter-row">
        <div className="chip-row" role="tablist" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.id || 'all'} type="button" role="tab" aria-selected={filter === f.id} className={`fchip ${filter === f.id ? 'on' : ''}`} onClick={() => pick(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="sr-staff-filter">
          <Autocomplete
            value={staffText}
            items={lists?.staff || []}
            filter={(p, t) => matches(p.name, t)}
            maxItems={30}
            placeholder="Any staff"
            inputProps={{ 'aria-label': 'Filter by staff' }}
            onChange={(v) => {
              setStaffText(v);
              if (!v.trim()) pickStaff('');
            }}
            onSelect={(p) => pickStaff(p.name)}
            renderItem={(p) => (
              <div>
                <div className="ac-title">{p.name}</div>
                <div className="ac-sub">{[p.lead && `${p.lead} as service person`, p.assist && `${p.assist} as assistant`].filter(Boolean).join(' · ')}</div>
              </div>
            )}
          />
          {staff && (
            <button type="button" className="icon-btn" aria-label="Any staff" onClick={() => pickStaff('')}>
              <Icon name="x" size={18} />
            </button>
          )}
        </div>
      </div>

      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Spinner />}
      {data && data.length === 0 && (
        <Empty icon="tool" title={debounced || staff ? 'No reports match' : filter === 'pending' ? 'No work is pending' : 'No reports yet'}>
          {!debounced && !filter && !staff && (
            <a href="#/sr/new" className="btn btn-primary">
              <Icon name="plus" size={18} /> Make the first report
            </a>
          )}
        </Empty>
      )}
      {data && data.length >= 200 && <p className="muted small list-hint">Latest 200 — search to find older reports</p>}
      {data && data.length > 0 && (
        <ul className="list">
          {data.map((r) => (
            <SrRow key={r.id} r={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SrRow({ r }) {
  const st = statusOf(r.status);
  const team = [r.service_person, ...r.assistants].filter(Boolean).join(', ');
  return (
    <li>
      <a href={`#/sr/${r.id}`} className="list-item sr-row">
        <span className={`type-icon ${r.status === 'pending' ? 'type-supply' : ''}`} aria-hidden="true">
          <Icon name="tool" size={20} />
        </span>
        <div className="li-main">
          <div className="li-top">
            <div className="li-title">
              {r.customer_name}
              {r.address_label ? <span className="muted"> · {r.address_label}</span> : null}
            </div>
            {r.status === 'pending' && <Badge tone={st.tone}>{st.label}</Badge>}
          </div>
          <div className="li-sub">
            {r.machine && <strong className="sr-machine">{r.machine}</strong>}
            {r.machine && ' — '}
            {firstLine(r.work_done || r.complaint, 90) || <span className="muted">No details</span>}
          </div>
          <div className="li-meta">
            <span className="quote-no">{r.sr_no}</span>
            <span>
              <Icon name="calendar" size={13} /> {fmtDate(r.service_date)} {r.day}
            </span>
            {team && (
              <span>
                <Icon name="users" size={13} /> {team}
              </span>
            )}
            {r.incharge_name && <span>Incharge {r.incharge_name}</span>}
            {r.material_count > 0 && (
              <span>
                <Icon name="box" size={13} /> {r.material_count} material{r.material_count > 1 ? 's' : ''}
              </span>
            )}
          </div>
        </div>
      </a>
    </li>
  );
}
