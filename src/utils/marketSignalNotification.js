export const MARKET_SIGNAL_NOTIFICATION = Object.freeze({
  title: 'זוהה אות בשוק',
  body: 'פתח את האפליקציה כדי לראות.',
});

export const UNVERIFIED_SIGNAL_NOTIFICATION = Object.freeze({
  title: 'Capital Flow',
  body: 'הפעם לא הצלחנו לאמת אות בשוק.',
});

export function marketSignalNotificationFor(results) {
  return Array.isArray(results) && results.length > 0 ? MARKET_SIGNAL_NOTIFICATION : UNVERIFIED_SIGNAL_NOTIFICATION;
}
