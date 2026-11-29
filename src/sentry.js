// Error monitoring — fully opt-in, mirrors server/sentry.js. With no
// VITE_SENTRY_DSN set at build time, every export here is a no-op, so local
// dev and any environment without a DSN behave exactly as before. Set
// VITE_SENTRY_DSN (same value as the server's SENTRY_DSN, since both point
// at the same Sentry project) to start reporting browser-side crashes.
//
// The SDK is loaded right after the first render instead of in the main
// bundle, so it never delays the first screen. Errors reported before it is
// ready are queued and sent once it loads.
const DSN = import.meta.env.VITE_SENTRY_DSN || '';
const enabled = !!DSN;

let sentryPromise = null;

function loadSentry() {
  if (!enabled) return Promise.resolve(null);
  if (!sentryPromise) {
    sentryPromise = import('@sentry/react')
      .then((Sentry) => {
        Sentry.init({
          dsn: DSN,
          environment: import.meta.env.MODE || 'production',
          tracesSampleRate: 0.1,
        });
        return Sentry;
      })
      .catch(() => null);
  }
  return sentryPromise;
}

if (enabled && typeof window !== 'undefined') {
  const start = () => loadSentry();
  if (document.readyState === 'complete') setTimeout(start, 0);
  else window.addEventListener('load', start, { once: true });
}

function captureException(error, context) {
  loadSentry().then((Sentry) => {
    if (Sentry) Sentry.captureException(error, context);
  });
}

export { captureException, enabled };
