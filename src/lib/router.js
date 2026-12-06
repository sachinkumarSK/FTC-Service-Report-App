// Tiny router on top of browser history (works the same in the browser and the Android app).
// Every screen change is a history entry with an index, so "back" can tell whether there is an
// earlier screen in the app, and each screen's scroll position is restored on return.
import { useEffect, useState } from 'react';

let idx = 0;
const scrollPos = new Map();

export function parseHash() {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path, parts: path.split('/').filter(Boolean), query: Object.fromEntries(new URLSearchParams(qs || '')) };
}

export function initHistory() {
  const st = window.history.state;
  if (st && typeof st.idx === 'number') idx = st.idx;
  else window.history.replaceState({ idx: 0 }, '');
}

export function navigate(to, { replace = false } = {}) {
  const url = '#' + String(to).replace(/^#/, '');
  if (replace) window.history.replaceState({ idx }, '', url);
  else {
    scrollPos.set(idx, window.scrollY);
    window.history.pushState({ idx: ++idx }, '', url);
  }
  window.dispatchEvent(new CustomEvent('ftc:route', { detail: { restore: false } }));
}

export const canGoBack = () => idx > 0;

/** Go to the previous screen. Returns false when already on the first screen. */
export function goBack() {
  if (idx > 0) {
    window.history.back();
    return true;
  }
  if (parseHash().parts.length) {
    navigate('/', { replace: true });
    return true;
  }
  return false;
}

export function useRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const onPop = (e) => {
      idx = e.state && typeof e.state.idx === 'number' ? e.state.idx : 0;
      setRoute(parseHash());
      const y = scrollPos.get(idx) || 0;
      // restore once the screen has rendered (cached data renders immediately)
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
    };
    const onRoute = () => {
      setRoute(parseHash());
      window.scrollTo(0, 0);
    };
    const onHash = () => setRoute(parseHash()); // URL typed by hand
    // In-app links (<a href="#/...">) become history entries with an index
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = e.target.closest && e.target.closest('a[href^="#"]');
      if (!a || a.target) return;
      e.preventDefault();
      navigate(a.getAttribute('href').slice(1));
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('ftc:route', onRoute);
    window.addEventListener('hashchange', onHash);
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('ftc:route', onRoute);
      window.removeEventListener('hashchange', onHash);
      document.removeEventListener('click', onClick);
    };
  }, []);
  return route;
}
