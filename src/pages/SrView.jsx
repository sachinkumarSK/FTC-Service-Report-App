import { useState } from 'react';
import { API, peek } from '../api.js';
import { useSettings, navigate, goBack } from '../App.jsx';
import { Icon, Spinner, ErrorBox, useAsync, Badge, Modal, useToast, Field } from '../components/ui.jsx';
import { fmtDate, fmtDateTime, firstLine, qtyText, todayISO } from '../lib/format.js';
import { addDays } from '../lib/calc.js';
import { statusOf, allDays, dayName, materialKind } from '../lib/sr.js';
import { quoteLink, dcLink, DC_KINDS, DC_CHOICES } from '../lib/links.js';
import { loadPdf, showPdf, pdfName } from '../pdf/load.js';
import { plainText } from '../lib/rich.js';

const KIND_NAME = Object.fromEntries(DC_KINDS.map((k) => [k.id, k.label]));
const timeText = (a, b) => (a || b ? `${a || '--:--'} to ${b || '--:--'}` : '');

/** the report as text, for WhatsApp / copying */
function summaryText(r) {
  const days = allDays(r);
  const lines = [
    `*Service Report ${r.sr_no}*`,
    days.length > 1 ? `Dates: ${fmtDate(r.service_date)} to ${fmtDate(days[days.length - 1].date)} (${days.length} days)` : `Date: ${fmtDate(r.service_date)} (${r.day})`,
    `Customer: ${r.customer_name}${r.address_label ? ' – ' + r.address_label : ''}`,
    r.incharge_name && `Incharge: ${r.incharge_name}`,
    r.machine && `Machine: ${r.machine}`,
    `Team: ${[...new Set(days.flatMap((d) => [d.service_person, ...(d.assistants || [])]))].filter(Boolean).join(', ')}`,
    r.complaint && `Complaint: ${r.complaint}`,
    r.cause && `Cause: ${r.cause}`,
    ...days.map((d) => d.work_done && `${days.length > 1 ? `Day ${d.day} (${fmtDate(d.date)})` : 'Solution'}: ${d.work_done}`),
    `Status: ${statusOf(r.status).label}`,
    r.status === 'pending' && r.pending_work && `*Pending:* ${r.pending_work}`,
    r.materials.length && `Materials:\n${r.materials.map((m, i) => `${i + 1}. ${firstLine(m.description, 80)} – ${qtyText(m.qty, m.unit)}`).join('\n')}`,
    r.remarks && `Remarks: ${r.remarks}`,
  ];
  return lines.filter(Boolean).join('\n');
}

export default function SrView({ id }) {
  const { settings } = useSettings();
  const toast = useToast();
  const { data: r, error, reload, setData } = useAsync(() => API.report(id), [id], peek(`/reports/${id}`));
  const { data: links, reload: reloadLinks } = useAsync(() => API.links(id), [id]);
  const [dcPicker, setDcPicker] = useState(null); // the "Raise DC" choice first shown, or ''
  const [busy, setBusy] = useState('');

  if (error && !r) return <div className="page"><ErrorBox error={error} onRetry={reload} /></div>;
  if (!r) return <Spinner />;
  const st = statusOf(r.status);
  const days = allDays(r);
  const pending = r.status === 'pending';

  const open = (url) => window.open(url, '_blank', 'noopener');
  const makeQuote = () => {
    open(quoteLink(r, settings.quoteAppUrl));
    API.started(r.id, 'quote').then(reload);
  };
  const makeDc = (choice, items, returnDate) => {
    setDcPicker(null);
    open(dcLink(r, choice.type, settings.dcAppUrl, { items, return_date: choice.type === 'returnable' ? returnDate : '', purpose: choice.purpose, note: choice.note }));
    API.started(r.id, 'dc', choice.type).then(reload);
  };
  const pdf = async (how) => {
    setBusy(how);
    try {
      const { servicePdf } = await loadPdf();
      await showPdf(servicePdf(r, settings), pdfName('Service Report', r.sr_no, r.customer_name), how);
    } catch (e) {
      toast(e.message || 'Could not make the PDF', 'err');
    } finally {
      setBusy('');
    }
  };
  const share = async () => {
    const text = summaryText(r);
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        toast('Copied — paste it in WhatsApp');
      }
    } catch {
      /* closed the share sheet */
    }
  };
  const markCompleted = async () => {
    if (!window.confirm(`Mark ${r.sr_no} as completed?`)) return;
    try {
      setData(await API.saveReport({ ...r, status: 'done', pending_work: '' }));
      toast(`${r.sr_no} completed`);
    } catch (e) {
      toast(e.message, 'err', 5000);
    }
  };
  const removeDay = async (n) => {
    if (!window.confirm(`Remove day ${n} from ${r.sr_no}?`)) return;
    try {
      setData(await API.removeDay(r.id, n));
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${r.sr_no}? This cannot be undone.`)) return;
    try {
      await API.deleteReport(r.id);
      toast(`${r.sr_no} deleted`);
      goBack();
    } catch (e) {
      toast(e.message, 'err');
    }
  };

  return (
    <div className="page sr-view">
      <div className="page-head">
        <button className="icon-btn" onClick={() => goBack() || navigate('/')} aria-label="Back">
          <Icon name="back" />
        </button>
        <h1>{r.sr_no}</h1>
        <Badge tone={st.tone} icon={pending ? 'clock' : 'checkCircle'}>
          {st.label}
          {days.length > 1 ? ` · ${days.length} days` : ''}
        </Badge>
      </div>

      {/* ------------------------------------------------ still pending: the next day goes into this same report */}
      {pending && (
        <section className="card sr-pending">
          <p>
            <Icon name="clock" size={18} /> <strong>Work pending</strong>
            {r.pending_work ? `: ${r.pending_work}` : ''}
          </p>
          <div className="row gap wrap">
            <a className="btn btn-primary" href={`#/sr/${r.id}/day`}>
              <Icon name="plus" size={18} /> Add next day’s work
            </a>
            <button className="btn" onClick={markCompleted}>
              <Icon name="checkCircle" size={18} /> Mark completed
            </button>
          </div>
          <p className="muted small">The next days are added to this report; it shows as pending until it is completed.</p>
        </section>
      )}

      {/* ------------------------------------------------ next steps */}
      <section className="card sr-actions">
        <h2 className="card-title">Next step</h2>
        <div className="sr-make">
          <button type="button" className="make-btn" onClick={makeQuote}>
            <Icon name="file" size={24} />
            <span>
              <strong>Make quotation</strong>
              <small>Opens the Quotation app with the customer, incharge and materials filled in; this report is attached to the quotation PDF</small>
            </span>
          </button>
          <button type="button" className="make-btn" onClick={() => setDcPicker('')}>
            <Icon name="truck" size={24} />
            <span>
              <strong>Make DC</strong>
              <small>Returnable (tools / trial), billed or unbilled challan, with the customer and materials filled in</small>
            </span>
          </button>
          {!pending && (
            <a className="make-btn" href={`#/sr/new?copy=${r.id}`}>
              <Icon name="repeat" size={24} />
              <span>
                <strong>New visit, same machine</strong>
                <small>A new report: same team, customer and machine</small>
              </span>
            </a>
          )}
        </div>
        {links && (links.quotes.length > 0 || links.dcs.length > 0) && (
          <div className="sr-links">
            <span className="field-label">Made from this report</span>
            <ul className="mini-list">
              {links.quotes.map((q) => (
                <li key={'q' + q.id}>
                  <a className="mini-row" href={`${settings.quoteAppUrl}/#/quote/${q.id}`} target="_blank" rel="noopener">
                    <Icon name="file" size={16} /> <strong>{q.quote_no}</strong> · {fmtDate(q.quote_date)} <span className="muted">— quotation{q.subject ? `: ${firstLine(q.subject, 50)}` : ''}</span>
                    {q.state && <Badge tone={q.state.id === 'awaiting' ? 'info' : q.state.id === 'closed' || q.state.id === 'revised' ? 'muted' : 'ok'}>{q.state.label}</Badge>}
                  </a>
                </li>
              ))}
              {links.dcs.map((d) => (
                <li key={'d' + d.id}>
                  <a className="mini-row" href={`${settings.dcAppUrl}/#/dc/${d.id}`} target="_blank" rel="noopener">
                    <Icon name="truck" size={16} /> <strong>{d.dc_no}</strong> · {fmtDate(d.dc_date)} <span className="muted">— {KIND_NAME[d.dc_type] || 'challan'}, {d.status}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={reloadLinks}>
          <Icon name="repeat" size={14} /> Check again for quotations / DCs
        </button>
      </section>

      {/* ------------------------------------------------ the report */}
      <section className="card">
        <dl className="sr-facts">
          <div>
            <dt>{days.length > 1 ? 'Dates' : 'Date'}</dt>
            <dd>
              {days.length > 1 ? `${fmtDate(r.service_date)} to ${fmtDate(days[days.length - 1].date)}` : fmtDate(r.service_date)}{' '}
              <span className="muted">{days.length > 1 ? `${days.length} days` : r.day}</span>
              {days.length === 1 && (r.time_in || r.time_out) && <div className="muted small">{timeText(r.time_in, r.time_out)}</div>}
            </dd>
          </div>
          <div>
            <dt>Customer</dt>
            <dd>
              <strong>{r.customer_name}</strong>
              {r.address_label && <span className="muted"> · {r.address_label}</span>}
              {r.source === 'excel' && r.excel_customer && r.excel_customer !== r.customer_name && <div className="muted small">In the Excel sheet: {r.excel_customer}</div>}
            </dd>
          </div>
          {r.incharge_name && (
            <div>
              <dt>Incharge</dt>
              <dd>
                {r.incharge_name}
                {r.incharge_designation && <span className="muted"> · {r.incharge_designation}</span>}
                {r.incharge_phone && (
                  <>
                    {' · '}
                    <a href={`tel:${r.incharge_phone}`}>{r.incharge_phone}</a>
                  </>
                )}
              </dd>
            </div>
          )}
          <div>
            <dt>Service person</dt>
            <dd>
              <strong>{r.service_person}</strong>
            </dd>
          </div>
          {r.assistants.length > 0 && (
            <div>
              <dt>Assistants</dt>
              <dd>{r.assistants.map((a, i) => `${i + 1}. ${a}`).join('   ')}</dd>
            </div>
          )}
          {r.machine && (
            <div>
              <dt>Machine</dt>
              <dd>{r.machine}</dd>
            </div>
          )}
          {r.work_type && (
            <div>
              <dt>Type of work</dt>
              <dd>{r.work_type}</dd>
            </div>
          )}
        </dl>
        <div className="ccs">
          <div>
            <h3>Complaint</h3>
            <p className="pre">{r.complaint || <span className="muted">-</span>}</p>
          </div>
          <div>
            <h3>Cause</h3>
            <p className="pre">{r.cause || <span className="muted">-</span>}</p>
          </div>
          <div>
            <h3>Solution / work done{days.length > 1 ? ' (day 1)' : ''}</h3>
            <p className="pre">{r.work_done || <span className="muted">-</span>}</p>
          </div>
        </div>
        {days.length > 1 && (
          <>
            <h3 className="sr-sub">Day by day</h3>
            <ol className="day-log">
              {days.map((d) => (
                <li key={d.day}>
                  <div className="row gap">
                    <strong className="grow">
                      Day {d.day} · {fmtDate(d.date)} {dayName(d.date)}
                      {timeText(d.time_in, d.time_out) && <span className="muted small"> · {timeText(d.time_in, d.time_out)}</span>}
                    </strong>
                    {d.day > 1 && (
                      <>
                        <a className="btn btn-sm btn-ghost" href={`#/sr/${r.id}/day/${d.day}`}>
                          <Icon name="edit" size={14} /> Edit
                        </a>
                        <button className="btn btn-sm btn-ghost" onClick={() => removeDay(d.day)} aria-label={`Remove day ${d.day}`}>
                          <Icon name="trash" size={14} />
                        </button>
                      </>
                    )}
                  </div>
                  <div className="muted small">{[d.service_person, ...(d.assistants || [])].join(', ')}</div>
                  <div className="pre">{d.work_done}</div>
                </li>
              ))}
            </ol>
          </>
        )}
        {pending && r.pending_work && (
          <dl className="sr-facts">
            <div className="wide pending">
              <dt>Pending work</dt>
              <dd className="pre">{r.pending_work}</dd>
            </div>
          </dl>
        )}
        {r.remarks && (
          <p>
            <span className="muted small">Remarks: </span>
            {r.remarks}
          </p>
        )}
        {r.materials.length > 0 && (
          <>
            <div className="row gap sr-sub-row">
              <h3 className="sr-sub grow">Materials</h3>
              <button type="button" className="btn btn-sm" onClick={() => setDcPicker(r.materials.some((m) => m.kind === 'tool') ? 'tools' : r.materials.some((m) => m.kind === 'trial') ? 'trial' : 'billed')}>
                <Icon name="truck" size={14} /> Raise DC
              </button>
            </div>
            <ol className="sr-materials">
              {r.materials.map((m, i) => (
                <li key={i}>
                  <span className="pre">{plainText(m.description)}</span>
                  <strong>{qtyText(m.qty, m.unit)}</strong>
                  <span className={`kind-chip kind-${m.kind || 'spare'}`}>{materialKind(m.kind).short}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <div className="action-row">
        <a className="btn" href={`#/sr/${r.id}/edit`}>
          <Icon name="edit" size={18} /> Edit
        </a>
        <button className="btn btn-primary" onClick={() => pdf('print')} disabled={!!busy}>
          <Icon name="printer" size={18} /> {busy === 'print' ? 'Making PDF…' : 'Print'}
        </button>
        <button className="btn" onClick={() => pdf('open')} disabled={!!busy}>
          <Icon name="eye" size={18} /> {busy === 'open' ? 'Opening…' : 'View PDF'}
        </button>
        <button className="btn" onClick={() => pdf('download')} disabled={!!busy}>
          <Icon name="download" size={18} /> Download PDF
        </button>
        <button className="btn" onClick={() => pdf('share')} disabled={!!busy} title="Share the PDF (WhatsApp, mail…)">
          <Icon name="whatsapp" size={18} /> Share PDF
        </button>
        <button className="btn" onClick={share}>
          <Icon name="share" size={18} /> Copy as text
        </button>
        <button className="btn btn-danger-ghost" onClick={remove}>
          <Icon name="trash" size={18} /> Delete
        </button>
      </div>

      {r.events?.length > 0 && (
        <section className="card">
          <h2 className="card-title">History</h2>
          <ul className="history">
            {r.events.map((e) => (
              <li key={e.id}>
                <span>{e.text}</span>
                <small className="muted">
                  {fmtDateTime(e.at)}
                  {e.user ? ` · ${e.user}` : ''}
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}

      {dcPicker !== null && <DcPicker r={r} first={dcPicker} onClose={() => setDcPicker(null)} onMake={makeDc} />}
    </div>
  );
}

/** "Raise DC": the kind of challan, which materials go on it, and (returnable) when they come back. */
function DcPicker({ r, first, onClose, onMake }) {
  const [choiceId, setChoiceId] = useState(first || 'tools');
  const choice = DC_CHOICES.find((c) => c.id === choiceId) || DC_CHOICES[0];
  const ticksFor = (c) => r.materials.map((m) => c.materials.includes(m.kind || 'spare'));
  const [ticks, setTicks] = useState(() => ticksFor(choice));
  const [returnDate, setReturnDate] = useState(addDays(todayISO(), choice.returnDays || 7));
  const pick = (c) => {
    setChoiceId(c.id);
    setTicks(ticksFor(c));
    if (c.returnDays) setReturnDate(addDays(todayISO(), c.returnDays));
  };
  const items = r.materials.filter((_, i) => ticks[i]);
  return (
    <Modal
      title="Raise DC"
      onClose={onClose}
      wide
      footer={
        <button className="btn btn-primary btn-lg" onClick={() => onMake(choice, items, returnDate)}>
          <Icon name="truck" size={18} /> Open in the DC app{items.length ? ` (${items.length} item${items.length > 1 ? 's' : ''})` : ''}
        </button>
      }
    >
      <div className="choice-list">
        {DC_CHOICES.map((c) => (
          <button type="button" key={c.id} className={`choice ${c.id === choiceId ? 'selected' : ''}`} onClick={() => pick(c)}>
            <span className="radio" aria-hidden="true" />
            <span className="choice-body">
              <strong>{c.label}</strong>
              <span>{c.hint}</span>
            </span>
          </button>
        ))}
      </div>
      {choice.type === 'returnable' && (
        <Field label="To come back by">
          <input type="date" value={returnDate} min={todayISO()} onChange={(e) => setReturnDate(e.target.value)} />
        </Field>
      )}
      {r.materials.length > 0 ? (
        <>
          <span className="field-label">Items on the challan</span>
          <ul className="dc-items">
            {r.materials.map((m, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={!!ticks[i]} onChange={(e) => setTicks((t) => t.map((x, j) => (j === i ? e.target.checked : x)))} />
                  <span className="grow">{firstLine(m.description, 80)}</span>
                  <strong>{qtyText(m.qty, m.unit)}</strong>
                  <span className={`kind-chip kind-${m.kind || 'spare'}`}>{materialKind(m.kind).short}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted small">No materials on this report: add the items in the DC app.</p>
      )}
      <p className="muted small">Everything can still be changed in the DC app before saving.</p>
    </Modal>
  );
}
