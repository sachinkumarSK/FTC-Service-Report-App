import { useState } from 'react';
import { API } from '../api.js';
import { Icon, Field } from '../components/ui.jsx';
import logo from '../assets/logo.png';

export default function Login({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError('');
    try {
      await API.login(password);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <img src={logo} alt="Fluidtec Controls" width="64" height="64" />
        <h1>Fluidtec Service Reports</h1>
        <p className="muted">Enter the app password to continue.</p>
        <Field label="Password">
          <input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p className="login-error">{error}</p>}
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy || !password}>
          <Icon name="check" size={18} /> {busy ? 'Checking…' : 'Log in'}
        </button>
      </form>
    </div>
  );
}
