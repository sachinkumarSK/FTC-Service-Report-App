import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { API, peek } from './api.js';
import { Icon, Spinner, ErrorBox } from './components/ui.jsx';
import { useRoute, navigate, goBack } from './lib/router.js';
import logo from './assets/logo.png';
import SrList from './pages/SrList.jsx';
import SrEditor from './pages/SrEditor.jsx';
import SrView from './pages/SrView.jsx';
import DayEditor from './pages/DayEditor.jsx';
import Settings from './pages/Settings.jsx';
import StaffReport from './pages/StaffReport.jsx';
import Login from './pages/Login.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';

export { navigate, goBack };

const SettingsCtx = createContext(null);
export const useSettings = () => useContext(SettingsCtx);

const NAV = [
  { to: '/', label: 'Reports', icon: 'list', match: (p) => p[0] === undefined || p[0] === 'sr' },
  { to: '/staff', label: 'Staff service report', icon: 'users', match: (p) => p[0] === 'staff' },
  { to: '/settings', label: 'Settings', icon: 'settings', match: (p) => p[0] === 'settings' },
];
const TAB_ROOTS = new Set(['/', '/staff', '/settings']);

function openTab(e, to) {
  e.preventDefault();
  const here = window.location.hash.replace(/^#/, '') || '/';
  if (here === to) return window.scrollTo({ top: 0, behavior: 'smooth' });
  navigate(to, { replace: TAB_ROOTS.has(here.split('?')[0]) });
}

export default function App() {
  const route = useRoute();
  const [settings, setSettings] = useState(() => peek('/settings') || null);
  const [error, setError] = useState(null);
  const [needLogin, setNeedLogin] = useState(false);

  const loadSettings = useCallback(() => {
    setError(null);
    return API.settings()
      .then((s) => {
        setSettings(s);
        setNeedLogin(false);
      })
      .catch((e) => (e.auth ? setNeedLogin(true) : setError(e)));
  }, []);

  useEffect(() => {
    loadSettings();
    const onLogout = () => {
      setSettings(null);
      setNeedLogin(true);
    };
    window.addEventListener('ftc:logged-out', onLogout);
    return () => window.removeEventListener('ftc:logged-out', onLogout);
  }, [loadSettings]);

  const { parts, query } = route;
  let page;
  if (needLogin) page = <Login onDone={loadSettings} />;
  else if (!settings) page = error ? <ErrorBox error={error} onRetry={loadSettings} /> : <Spinner />;
  else if (parts[0] === 'sr' && parts[1] === 'new') page = <SrEditor key={'new' + JSON.stringify(query)} query={query} />;
  else if (parts[0] === 'sr' && parts[2] === 'day') page = <DayEditor key={'day' + parts[1] + (parts[3] || '')} id={parts[1]} n={parts[3]} />;
  else if (parts[0] === 'sr' && parts[2] === 'edit') page = <SrEditor key={'edit' + parts[1]} id={parts[1]} />;
  else if (parts[0] === 'sr' && parts[1]) page = <SrView key={parts[1]} id={parts[1]} query={query} />;
  else if (parts[0] === 'staff') page = <StaffReport query={query} />;
  else if (parts[0] === 'settings') page = <Settings onSaved={setSettings} />;
  else page = <SrList query={query} />;

  const focus = needLogin || (parts[0] === 'sr' && (parts[1] === 'new' || parts[2] === 'edit' || parts[2] === 'day'));

  return (
    <SettingsCtx.Provider value={{ settings, setSettings, reloadSettings: loadSettings }}>
      <div className={`shell tint-blocks ${focus ? "focus" : ""}`}>
        <header className="topbar">
          <a href="#/" className="brand" aria-label="Home" onClick={(e) => openTab(e, '/')}>
            <img src={logo} alt="" width="34" height="34" />
            <span className="brand-text">
              <strong>FLUIDTEC CONTROLS</strong>
              <small>Service Report</small>
            </span>
          </a>
          <nav className="topnav" aria-label="Main">
            {NAV.map((n) => (
              <a key={n.to} href={'#' + n.to} className={n.match(parts) ? 'active' : ''} onClick={(e) => openTab(e, n.to)}>
                <Icon name={n.icon} size={18} />
                {n.label}
              </a>
            ))}
          </nav>
          <a href="#/sr/new" className="btn btn-primary btn-sm topbar-new">
            <Icon name="plus" size={18} /> New report
          </a>
        </header>
        <main className="main">
          <ErrorBoundary key={parts.join('/')}>{page}</ErrorBoundary>
        </main>
        <nav className="bottomnav" aria-label="Main">
          {NAV.map((n) => (
            <a key={n.to} href={'#' + n.to} className={n.match(parts) ? 'active' : ''} onClick={(e) => openTab(e, n.to)}>
              <Icon name={n.icon} size={22} />
              <span>{n.label}</span>
            </a>
          ))}
        </nav>
      </div>
    </SettingsCtx.Provider>
  );
}
