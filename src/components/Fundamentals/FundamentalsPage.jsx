import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import useSeo from '../../hooks/useSeo';
import FundamentalsReport from './FundamentalsReport';
import { QuickPicks } from '../shared/MarketHighlights';
import { friendlyError, formatPrice } from '../../utils/format';

const SYMBOL_RE = /^[A-Za-z0-9.-]{1,10}$/;

// A research report per ticker, built on the "Ultimate Analysis" protocol:
// business, numbers card from SEC filings, growth and cash quality, capital
// allocation, red flags and valuation in context (FundamentalsReport).

// Quick-access chips for the last few tickers looked up — a device-local
// convenience, not app data, so plain localStorage is enough. Scoped per
// account (like the app's other per-user localStorage keys) so switching
// users on the same browser doesn't leak one customer's tickers to another.
const RECENT_KEY_PREFIX = 'vs_fund_recent:';
const MAX_RECENT = 5;

function loadRecentTickers(userId) {
  if (!userId) return [];
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY_PREFIX + userId));
    return Array.isArray(raw) ? raw.slice(0, MAX_RECENT) : [];
  } catch (e) {
    return [];
  }
}
function saveRecentTicker(userId, symbol) {
  const next = [symbol, ...loadRecentTickers(userId).filter((s) => s !== symbol)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY_PREFIX + userId, JSON.stringify(next));
  } catch (e) {
    // localStorage unavailable/full — the chips are a convenience, not
    // required for the lookup itself, so just skip persisting silently.
  }
  return next;
}

function removeRecentTicker(userId, symbol) {
  const next = loadRecentTickers(userId).filter((ticker) => ticker !== symbol);
  try {
    localStorage.setItem(RECENT_KEY_PREFIX + userId, JSON.stringify(next));
  } catch (e) {
    // This is a convenience-only local preference. Keep the visible state
    // correct even when persistent browser storage is unavailable.
  }
  return next;
}

export default function FundamentalsPage({ onUpgrade, onSignIn, onCreateAccount }) {
  useSeo({
    title: 'ניתוח פנדמנטלי למניות | Capital Flow',
    description:
      'ניתוח פנדמנטלי לכל מניה מתוך הדוחות ל־SEC: הכנסות, רווחיות, תזרים, חוב, דילול, נורות אדומות ומכפילים מול מתחרות.',
    path: '/fundamentals',
  });

  const { getToken, user } = useAuth();
  // Premium/Elite always; a free account also gets full (unlimited) access
  // for its 7-day trial — user.elite_access is the same server-computed
  // flag every other trial-widened feature reads (see server/routes/auth.js
  // and requirePremiumOrTrial), so this can't drift out of sync with the
  // backend's own gate on GET /api/fundamentals.
  const hasAccess = !!(user && (user.is_premium || user.elite_access));

  const [symbolInput, setSymbolInput] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [dataStatus, setDataStatus] = useState(null);
  const [quoteDataStatus, setQuoteDataStatus] = useState(null);
  const [recentTickers, setRecentTickers] = useState(() => loadRecentTickers(user && user.id));

  async function lookupSymbol(symbol) {
    if (!user) {
      onSignIn();
      return;
    }
    if (!hasAccess) {
      onUpgrade();
      return;
    }
    if (!SYMBOL_RE.test(symbol)) {
      setError('יש להזין סימול מניה תקין.');
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);
    setDataStatus(null);
    setQuoteDataStatus(null);

    try {
      const res = await fetch('/api/fundamentals?symbol=' + encodeURIComponent(symbol), {
        headers: { Authorization: 'Bearer ' + getToken() },
      });
      if (res.status === 403) {
        onUpgrade();
        throw new Error('התכונה זמינה במסלול בתשלום');
      }
      if (res.status === 404) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'No data found for ' + symbol + ' right now — try again in a few minutes.');
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'לא הצלחנו לטעון את הנתונים');
      }
      const d = await res.json();
      setResult(d.result);
      setDataStatus(d.dataStatus || null);
      setQuoteDataStatus(d.quoteDataStatus || null);
      setRecentTickers(saveRecentTicker(user.id, symbol));
    } catch (e2) {
      setError(friendlyError(e2?.message));
    } finally {
      setLoading(false);
    }
  }

  function runLookup(e) {
    e.preventDefault();
    lookupSymbol(symbolInput.trim().toUpperCase());
  }

  function lookupRecent(symbol) {
    setSymbolInput(symbol);
    lookupSymbol(symbol);
  }

  function removeRecent(symbol) {
    if (!user) return;
    setRecentTickers(removeRecentTicker(user.id, symbol));
  }

  if (!hasAccess) {
    return (
      <div className="page-content fund-page">
        <section className="empty-rich fund-guest-empty" aria-labelledby="fund-guest-title">
          <div className="empty-rich-skeleton" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div className="empty-rich-skeleton-card" key={i}>
                <div className="empty-rich-skeleton-bar-label" />
                <div className={'empty-rich-skeleton-bar-value' + (i % 2 === 0 ? ' accent' : '')} />
              </div>
            ))}
          </div>
          <div className="empty-rich-overlay">
            <div className="empty-rich-card empty-rich-guest-card fund-guest-card">
              <div className="empty-rich-icon">
                <img src="/icon-192.png" alt="" />
              </div>
              <span className="empty-rich-kicker">מחקר פיננסי</span>
              <h3 id="fund-guest-title">להכיר את המניה לפני שמחליטים.</h3>
              <p>הכנסות, רווחיות, תזרים, חוב ונורות אדומות מתוך הדוחות הרשמיים, לפני שממשיכים במחקר.</p>
              <div className="empty-rich-pills">
                <span className="empty-rich-pill">מדדים פיננסיים</span>
                <span className="empty-rich-pill">חיפוש לפי סימול</span>
                <span className="empty-rich-pill">מידע ברור</span>
              </div>
              <button className="empty-rich-cta" onClick={user ? onUpgrade : onCreateAccount || onSignIn}>
                {user ? 'שדרוג ל־Premium' : 'יצירת חשבון'}
                {!user && <span aria-hidden="true">←</span>}
              </button>
              {!user && (
                <div className="empty-rich-signin">
                  <span>כבר יש לך חשבון?</span>{' '}
                  <button type="button" onClick={onSignIn}>
                    התחברות
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="fund-guest-note">
          <span className="fund-guest-note-icon" aria-hidden="true">
            i
          </span>
          המידע הפיננסי מיועד ללימוד ולמחקר בלבד ואינו ייעוץ השקעות.
        </div>
      </div>
    );
  }

  return (
    <div className="page-content fund-page">
      <header className="fund-workspace-head">
        <h1>ניתוח פנדמנטלי</h1>
        <p>תמונת החברה לפני המשך המחקר.</p>
      </header>
      <div className="fund-panel">
        <form className="fund-search-row" onSubmit={runLookup}>
          <div className="fund-search-field">
            <svg
              className="fund-search-icon"
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              className="fund-search-input"
              type="text"
              value={symbolInput}
              onChange={(e) => setSymbolInput(e.target.value)}
              placeholder="סימול מניה — לדוגמה AAPL"
              maxLength={10}
              autoCapitalize="characters"
              spellCheck={false}
            />
          </div>
          <button className="scan-btn fund-analyze-btn" type="submit" disabled={loading || !symbolInput.trim()}>
            {loading ? 'בודקים…' : 'בדיקת מניה'}
          </button>
        </form>

        {!result && !loading && <QuickPicks onPick={lookupRecent} />}
        {recentTickers.length > 0 && (
          <div className="fund-recent">
            <span className="fund-recent-label">חיפושים אחרונים</span>
            {recentTickers.map((sym) => (
              <div key={sym} className="fund-recent-chip">
                <button type="button" className="fund-recent-open" disabled={loading} onClick={() => lookupRecent(sym)}>
                  {sym}
                </button>
                <button
                  type="button"
                  className="fund-recent-remove"
                  disabled={loading}
                  onClick={() => removeRecent(sym)}
                  aria-label={`הסרת ${sym} מהחיפושים האחרונים`}
                  title={`הסרת ${sym}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && <div className="error-bar">{error}</div>}

      {loading && (
        <div className="fund-result fund-skeleton">
          <div className="fund-result-head">
            <div className="fund-result-id">
              <span className="skel-bar skel-symbol" />
              <span className="skel-bar skel-name" />
            </div>
            <div className="fund-result-quote">
              <span className="skel-bar skel-price" />
              <span className="skel-bar skel-change" />
            </div>
          </div>
          <div className="fund-grid">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="fund-tile">
                <div className="fund-tile-top">
                  <span className="skel-bar skel-tile-label" />
                  <span className="skel-bar skel-tile-sub" />
                </div>
                <span className="skel-bar skel-tile-value" />
              </div>
            ))}
          </div>
          <div className="fund-loading-caption">
            טוענים נתונים עבור <span className="mono">{symbolInput.trim().toUpperCase()}</span>…
          </div>
        </div>
      )}

      {result && !loading && (
        <div className="fund-result">
          <div className="fund-result-head">
            <div className="fund-result-id">
              <span className="fund-result-symbol">{result.symbol}</span>
              <span className="fund-result-name">{result.name}</span>
            </div>
            <div className="fund-result-quote">
              <span className="fund-result-price">
                <bdi dir="ltr">{formatPrice(result.price)}</bdi>
              </span>
              <span
                className={
                  'fund-result-change ' + (result.change == null ? '' : result.change >= 0 ? 'is-up' : 'is-down')
                }
              >
                {result.change == null
                  ? '—'
                  : (result.change >= 0 ? '▲ ' : '▼ ') + Math.abs(result.change).toFixed(2) + '%'}
              </span>
              <span className="fund-result-cap">
                תאריך הניתוח: <bdi dir="ltr">{new Date().toISOString().slice(0, 10)}</bdi>
              </span>
            </div>
          </div>

          {dataStatus && dataStatus !== 'complete' && (
            <div className={'data-status-banner ' + dataStatus} role="status">
              <strong>
                {dataStatus === 'unavailable' ? 'נתוני השוק אינם זמינים כרגע.' : 'חלק מהנתונים לא אומתו.'}
              </strong>{' '}
              {quoteDataStatus === 'stale'
                ? 'המחיר המוצג אינו עדכני. אפשר לבדוק שוב בעוד כמה דקות.'
                : 'יש לבדוק שוב את הנתונים לפני הסתמכות עליהם.'}
            </div>
          )}

          {result.unverified && result.unverified.report && (
            <div className="data-status-banner partial" role="status">
              <strong>חלק מהמקורות לא ענו כרגע.</strong> חלקים שמסומנים ״לא נמצא״ עשויים להופיע אם תבדוק שוב בעוד כמה
              דקות.
            </div>
          )}
          {result.hasFilings === false && (
            <div className="fund-empty-hint">
              לא נמצאו דוחות 10-K ו־10-Q למניה הזו. ייתכן שזו חברה זרה שמגישה דוחות אחרים, או קרן סל.
            </div>
          )}
          {result.report && <FundamentalsReport report={result.report} />}
        </div>
      )}
    </div>
  );
}
