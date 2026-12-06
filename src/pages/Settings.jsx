import { useState } from 'react';
import { API } from '../api.js';
import { useSettings } from '../App.jsx';
import { Icon, Field, useToast, useAsync, Spinner, ErrorBox } from '../components/ui.jsx';
import { fyOf } from '../lib/calc.js';
import { todayISO } from '../lib/format.js';
import { formatSrNo } from '../lib/sr.js';

const saveFile = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

export default function Settings({ onSaved }) {
  const { settings } = useSettings();
  const toast = useToast();
  const fy = fyOf(todayISO());
  const [form, setForm] = useState(() => ({
    prefix: settings.numbering.prefix,
    pad: settings.numbering.pad,
    startAt: settings.numbering.startAt?.[fy] || '',
    quoteApp: settings.quoteApp || '',
    dcApp: settings.dcApp || '',
  }));
  const [saving, setSaving] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      const startAt = { ...(settings.numbering.startAt || {}) };
      if (Number(form.startAt) > 0) startAt[fy] = Number(form.startAt);
      else delete startAt[fy];
      onSaved(await API.saveSettings({ numbering: { prefix: form.prefix, pad: Number(form.pad), startAt }, quoteApp: form.quoteApp, dcApp: form.dcApp }));
      toast('Settings saved');
    } catch (e) {
      toast(e.message, 'err', 5000);
    } finally {
      setSaving(false);
    }
  };

  const [from, setFrom] = useState(`20${fy.slice(0, 2)}-04-01`);
  const [to, setTo] = useState(todayISO());

  return (
    <div className="page">
      <div className="page-head">
        <h1>Settings</h1>
        {settings.user && <span className="muted small head-note">{settings.user}</span>}
      </div>

      <StaffCard />
      <WorkTypesCard />

      <section className="card">
        <h2 className="card-title">Report numbers</h2>
        <div className="grid-2">
          <Field label="Prefix" name="numbering.prefix">
            <input value={form.prefix} onChange={(e) => set({ prefix: e.target.value })} />
          </Field>
          <Field label="Digits">
            <input type="number" min="1" max="6" value={form.pad} onChange={(e) => set({ pad: e.target.value })} />
          </Field>
          <Field label={`Continue ${fy} from number`} hint="Empty: after the last saved report" className="span-2">
            <input type="number" min="1" value={form.startAt} onChange={(e) => set({ startAt: e.target.value })} />
          </Field>
        </div>
        <p className="muted small">Example: {formatSrNo(form.prefix, Number(form.startAt) || 1, fy, Number(form.pad) || 3)}</p>
      </section>

      <section className="card">
        <h2 className="card-title">Linked apps</h2>
        <Field label="Quotation app" hint={`Make quotation opens: ${settings.quoteAppUrl}`}>
          <input value={form.quoteApp} onChange={(e) => set({ quoteApp: e.target.value })} placeholder={settings.quoteAppUrl} />
        </Field>
        <Field label="DC app" hint={`Make DC opens: ${settings.dcAppUrl}`}>
          <input value={form.dcApp} onChange={(e) => set({ dcApp: e.target.value })} placeholder={settings.dcAppUrl} />
        </Field>
        <p className="muted small">Leave empty to use the server's setting. Customers come from the Quotation app's database{settings.dcLinked ? '; challans made from reports are read from the DC app' : ''}.</p>
      </section>

      <div className="action-row">
        <button className="btn btn-primary btn-lg" onClick={save} disabled={saving}>
          <Icon name="save" size={18} /> {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>

      <section className="card">
        <h2 className="card-title">Export to Excel</h2>
        <div className="grid-2">
          <Field label="From">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <div className="row gap wrap">
          <button className="btn" onClick={() => API.exportCsv(from, to).then((b) => saveFile(b, `service-reports-${from}-to-${to}.csv`), (e) => toast(e.message, 'err'))}>
            <Icon name="download" size={18} /> Download (CSV, opens in Excel)
          </button>
          <button className="btn btn-ghost" onClick={() => API.backup().then((b) => saveFile(b, `fluidtec-service-backup-${todayISO()}.json`), (e) => toast(e.message, 'err'))}>
            <Icon name="download" size={18} /> Backup (JSON)
          </button>
        </div>
      </section>
    </div>
  );
}

/** Our staff: names in the service person / assistant dropdowns. */
function StaffCard() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => API.picklist('staff'), []);
  const [name, setName] = useState('');
  const [rename, setRename] = useState(null); // { from, to }

  const add = async () => {
    try {
      await API.setPick('staff', name, false);
      setName('');
      reload();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  const hide = async (n, hidden) => {
    await API.setPick('staff', n, hidden).catch((e) => toast(e.message, 'err'));
    reload();
  };
  const doRename = async () => {
    if (!window.confirm(`Change ${rename.from} to ${rename.to.toUpperCase()} on every report?`)) return;
    try {
      const r = await API.renameStaff(rename.from, rename.to);
      toast(`Changed on ${r.changed} report${r.changed === 1 ? '' : 's'}`);
      setRename(null);
      reload();
    } catch (e) {
      toast(e.message, 'err');
    }
  };

  return (
    <section className="card">
      <h2 className="card-title">Our service staff</h2>
      <p className="muted small">Offered as service person and assistants. A name typed on a report is added by itself. Fix a misspelling with “Rename”: it changes every report.</p>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Spinner />}
      {data && (
        <ul className="staff-list">
          {data.list.map((p) => (
            <li key={p.name}>
              {rename?.from === p.name ? (
                <span className="row gap grow">
                  <input autoFocus value={rename.to} onChange={(e) => setRename({ ...rename, to: e.target.value.toUpperCase() })} aria-label="New name" />
                  <button className="btn btn-sm btn-primary" disabled={!rename.to.trim()} onClick={doRename}>
                    Save
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => setRename(null)}>
                    Cancel
                  </button>
                </span>
              ) : (
                <>
                  <span className="grow">
                    <strong>{p.name}</strong>
                    <small className="muted">
                      {' '}
                      {[p.lead && `${p.lead}× service person`, p.assist && `${p.assist}× assistant`].filter(Boolean).join(' · ') || 'added by hand'}
                    </small>
                  </span>
                  <button className="btn btn-sm btn-ghost" onClick={() => setRename({ from: p.name, to: p.name })}>
                    Rename
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => hide(p.name, true)} title="Take off the dropdown (reports are not changed)">
                    Hide
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {data?.hidden.length > 0 && (
        <p className="muted small">
          Hidden:{' '}
          {data.hidden.map((n) => (
            <button key={n} className="fchip" onClick={() => hide(n, false)} title="Show again">
              {n} <Icon name="undo" size={12} />
            </button>
          ))}
        </p>
      )}
      <div className="row gap">
        <input value={name} onChange={(e) => setName(e.target.value.toUpperCase())} placeholder="New staff name" aria-label="New staff name" />
        <button className="btn" disabled={!name.trim()} onClick={add}>
          <Icon name="plus" size={16} /> Add
        </button>
      </div>
    </section>
  );
}

function WorkTypesCard() {
  const toast = useToast();
  const { data, reload } = useAsync(() => API.picklist('work_type'), []);
  const [name, setName] = useState('');
  const setPick = (n, hidden) =>
    API.setPick('work_type', n, hidden)
      .then(() => {
        setName('');
        reload();
      })
      .catch((e) => toast(e.message, 'err'));
  return (
    <section className="card">
      <h2 className="card-title">Types of work</h2>
      <div className="pick-chips">
        {(data?.list || []).map((w) => (
          <span key={w.name} className="fchip">
            {w.name}
            <button type="button" aria-label={`Hide ${w.name}`} onClick={() => setPick(w.name, true)}>
              <Icon name="x" size={12} />
            </button>
          </span>
        ))}
        {(data?.hidden || []).map((n) => (
          <button key={n} type="button" className="fchip fchip-off" onClick={() => setPick(n, false)} title="Show again">
            {n} <Icon name="undo" size={12} />
          </button>
        ))}
      </div>
      <div className="row gap">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New type of work" aria-label="New type of work" />
        <button className="btn" disabled={!name.trim()} onClick={() => setPick(name, false)}>
          <Icon name="plus" size={16} /> Add
        </button>
      </div>
    </section>
  );
}
