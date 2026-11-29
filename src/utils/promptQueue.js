import { useEffect, useState } from 'react';
import { hasAnswered } from '../analytics';

// One prompt at a time. A first visit only asks about privacy; the
// notifications offer waits until the person has run a scan of their own; the
// "add to home screen" offer waits for a later visit and never shares a
// session with the notifications offer.
const FIRST_SCAN_KEY = 'cf_first_scan_done';
const VISITS_KEY = 'cf_visit_count';
const SESSION_KEY = 'cf_prompt_shown_this_session';
const EVENT = 'cf:prompts';

function read(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function write(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Private mode or blocked storage: prompts simply stay quiet.
  }
}

let visitCounted = false;
function visitCount() {
  if (typeof window === 'undefined') return 0;
  if (!visitCounted) {
    visitCounted = true;
    if (!read(window.sessionStorage, 'cf_visit_counted')) {
      write(window.sessionStorage, 'cf_visit_counted', '1');
      write(window.localStorage, VISITS_KEY, String(Number(read(window.localStorage, VISITS_KEY) || 0) + 1));
    }
  }
  return Number(read(window.localStorage, VISITS_KEY) || 0);
}

export function notifyPromptsChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

export function markFirstScanDone() {
  if (typeof window === 'undefined' || read(window.localStorage, FIRST_SCAN_KEY)) return;
  write(window.localStorage, FIRST_SCAN_KEY, '1');
  notifyPromptsChanged();
}

export function markPromptShown() {
  if (typeof window !== 'undefined') write(window.sessionStorage, SESSION_KEY, '1');
}

function state() {
  if (typeof window === 'undefined') return { push: false, install: false };
  const consent = hasAnswered();
  const scanned = !!read(window.localStorage, FIRST_SCAN_KEY);
  const shownThisSession = !!read(window.sessionStorage, SESSION_KEY);
  return {
    push: consent && scanned,
    install: consent && scanned && visitCount() >= 2 && !shownThisSession,
  };
}

export function usePromptGate(kind) {
  const [allowed, setAllowed] = useState(() => state()[kind]);
  useEffect(() => {
    const update = () => setAllowed(state()[kind]);
    window.addEventListener(EVENT, update);
    return () => window.removeEventListener(EVENT, update);
  }, [kind]);
  return allowed;
}
