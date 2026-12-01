export function fmt(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  n = Number(n);
  if (n >= 1e12) return (n / 1e12).toFixed(1) + 'T';
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n);
}

export function parseVolInput(str) {
  if (!str) return 0;
  var s = str.trim().toUpperCase();
  if (s.endsWith('M')) return parseFloat(s) * 1e6;
  if (s.endsWith('K')) return parseFloat(s) * 1e3;
  if (s.endsWith('B')) return parseFloat(s) * 1e9;
  return parseFloat(s) || 0;
}

// Human-readable summary of a watchlist alert's threshold, shared by every
// alert button (Capital Flow, MA Scanner, Watchlist) so the tooltip stays in
// sync across all three no matter which one changes the alert.
export function alertLevelLabel(level) {
  if (!level) return '';
  return level.type === 'price' ? '$' + level.targetPrice : level.minRatio + 'x';
}

const USER_ERROR_COPY = Object.freeze({
  'Prices are temporarily unavailable. Please try again.': 'המחירים אינם זמינים כרגע. אפשר לנסות שוב.',
  "We couldn't save your watchlist change. Please try again.":
    'לא הצלחנו לשמור את השינוי ברשימת המעקב. אפשר לנסות שוב.',
  "We couldn't load your saved watchlist. Please try again.": 'לא הצלחנו לטעון את רשימת המעקב. אפשר לנסות שוב.',
  'Your watchlist is full. Remove a ticker before adding another.':
    'רשימת המעקב מלאה. יש להסיר מניה לפני הוספת מניה נוספת.',
  'Could not load scheduled scans': 'לא הצלחנו לטעון את הסריקות המתוזמנות. אפשר לנסות שוב.',
  'Failed to create schedule': 'לא הצלחנו לשמור את התזמון. אפשר לנסות שוב.',
  'That date and time have already passed': 'יש לבחור תאריך ושעה עתידיים.',
  'Failed to update schedule': 'לא הצלחנו לעדכן את התזמון. אפשר לנסות שוב.',
  'Failed to remove schedule': 'לא הצלחנו להסיר את התזמון. אפשר לנסות שוב.',
  'Push notifications are not supported in this browser.':
    'התראות למכשיר אינן זמינות בדפדפן הזה. באייפון מוסיפים את האתר למסך הבית ופותחים מהאייקון.',
  'Allow notifications in your browser settings to enable push.': 'יש לאפשר התראות בהגדרות הדפדפן.',
  'Push notifications are temporarily unavailable.': 'ההתראות אינן זמינות כרגע. אפשר לנסות שוב.',
  'Could not save notification access. Please try again.': 'לא הצלחנו לשמור את הגדרת ההתראות. אפשר לנסות שוב.',
  'Could not enable notifications. Please try again.': 'לא הצלחנו להפעיל התראות. אפשר לנסות שוב.',
  'Could not disable notifications. Please try again.': 'לא הצלחנו לכבות התראות. אפשר לנסות שוב.',
  "We couldn't load scan results. Please try again.": 'לא הצלחנו לקבל תוצאות לסריקה. אפשר לנסות שוב.',
  'Your scan is taking longer than expected. Please try again.': 'הסריקה מתעכבת. אפשר לנסות שוב.',
  'Notification setup was interrupted. Please try again.': 'הגדרת ההתראות נקטעה. אפשר לנסות שוב.',
});

const GENERIC_ERROR = 'לא הצלחנו להשלים את הפעולה. אפשר לנסות שוב.';
const HEBREW = /[\u0590-\u05FF]/;

/* Turns a raw fetch-rejection message into something a user can act on.
   Known server and client messages map to Hebrew copy; Hebrew messages are
   already our own trusted copy and pass through unchanged. */
export function friendlyError(message) {
  if (typeof message !== 'string') return GENERIC_ERROR;
  if (Object.hasOwn(USER_ERROR_COPY, message)) return USER_ERROR_COPY[message];
  if (HEBREW.test(message) && message.length <= 300 && !/[<>]/.test(message)) return message;
  if (message === 'Scan already in progress') {
    return 'סריקה כבר מתבצעת. יש להמתין לסיום שלה.';
  }
  var m = message.toLowerCase();
  if (m.includes('fetch') || m.includes('network')) {
    return 'לא הצלחנו להתחבר. יש לבדוק את החיבור ולנסות שוב.';
  }
  if (m.includes('sign in') || m === 'unauthorized') return 'יש להתחבר לחשבון כדי להמשיך.';
  if (m.includes('too many') || m.includes('rate limit'))
    return 'בוצעו יותר מדי ניסיונות. אפשר לנסות שוב בעוד כמה דקות.';
  if (m.includes('notification') && (m.includes('denied') || m.includes('blocked'))) {
    return 'ההתראות חסומות. יש לאפשר אותן בהגדרות הדפדפן.';
  }
  // Never return an arbitrary API/provider error, HTML, identifier or stack
  // trace. Components can render their own trusted, localized instructions.
  return GENERIC_ERROR;
}

// Display form of a change for people: a direction arrow plus the signed
// percent, so a move never depends on red/green alone (color blindness).
// The PDF export keeps formatSignedPercent (its font has no arrows).
export function formatChange(value, decimals = 2) {
  const text = formatSignedPercent(value, decimals);
  if (text === '—') return text;
  const number = Number(value);
  return (number > 0 ? '▲ ' : number < 0 ? '▼ ' : '') + text;
}

// Financial values can be unavailable (null) independently from being zero.
// Keep that distinction visible everywhere a live percentage is rendered.
export function formatSignedPercent(value, decimals = 2) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const number = Number(value);
  return (number >= 0 ? '+' : '') + number.toFixed(decimals) + '%';
}

// Prices are only meaningful when they are finite and positive. Keep an
// unavailable quote visibly unavailable instead of letting a malformed/null
// provider value crash a result card or becoming a fake "$0.00".
export function formatPrice(value, decimals = 2) {
  if (typeof value !== 'number' && typeof value !== 'string') return '—';
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '—';
  return '$' + number.toFixed(decimals);
}

// Ratios are provider data too. Keep an unavailable RVOL visible instead of
// allowing a malformed value to throw while rendering an entire result list.
export function formatRatio(value, decimals = 2) {
  if (typeof value !== 'number' && typeof value !== 'string') return '—';
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '—';
  return number.toFixed(decimals) + 'x';
}

// Company names from the data providers carry legal suffixes ("Inc.",
// "Corporation", "Company, Incorporated") that crowd a results row. Strip
// them, repeatedly, so only the name people recognize is left.
const LEGAL_SUFFIX =
  /[,\s]+(Inc\.?|Incorporated|Corporation|Corp\.?|Company|Co\.?|plc|Ltd\.?|Limited|N\.V\.|S\.A\.|L\.P\.)$/i;
export function shortCompanyName(name) {
  let value = String(name || '').trim();
  let previous;
  do {
    previous = value;
    value = value.replace(LEGAL_SUFFIX, '').trim();
    // "Johnson & Johnson" style names stop here: "McCormick & Company" must
    // not lose the word after its ampersand.
    if (value.endsWith('&')) value = previous;
  } while (value !== previous && value);
  return value || String(name || '');
}
