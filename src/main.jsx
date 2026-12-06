import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { ToastProvider } from './components/ui.jsx';
import { initHistory } from './lib/router.js';
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import './styles.css';
import './suite.css';
import './sr.css';

initHistory();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>
);

// Installable web app ("Add to Home screen"). Service workers only run on https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
