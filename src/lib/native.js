// "Back" handling shared by popups and screens (Escape key / browser back). Web-only version of the
// Quotation and DC apps' native.js: popups and suggestion lists (priority 1) close before a screen's
// own handler such as "discard changes?" (priority 0).
import { useEffect, useRef } from 'react';

const handlers = [];
let order = 0;

export function useBackHandler(handler, active = true, priority = 1) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    const entry = { run: () => ref.current(), priority, order: ++order };
    handlers.push(entry);
    return () => {
      const i = handlers.indexOf(entry);
      if (i >= 0) handlers.splice(i, 1);
    };
  }, [active, priority]);
}

export function tapFeedback() {}
