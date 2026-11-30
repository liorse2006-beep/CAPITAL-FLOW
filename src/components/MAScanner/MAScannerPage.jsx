import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import useScanQuota from '../../hooks/useScanQuota';
import useMovingAverageScan from '../../hooks/useMovingAverageScan';
import ScanLoader from '../shared/ScanLoader';
import ScheduleScan from '../shared/ScheduleScan';
import MobileResultSort from '../shared/MobileResultSort';
import ShareScanResults from '../shared/ShareScanResults';
import TermHint from '../shared/TermHint';
import { MaHighlights } from '../shared/MarketHighlights';
import { categoryQuota } from '../../utils/quota';
import useSeo from '../../hooks/useSeo';
import { sectorName } from '../../utils/marketCopy';
import { friendlyError, alertLevelLabel, formatPrice, formatChange } from '../../utils/format';

const MA_OPTIONS = [9, 20, 50, 150];
const DISTANCE_OPTIONS = [1, 2];
const ALL_SECTORS = [
  'Technology',
  'Financials',
  'Health Care',
  'Consumer Discretionary',
  'Consumer Staples',
  'Energy',
  'Industrials',
  'Materials',
  'Real Estate',
  'Utilities',
  'Communication Services',
  'Semiconductors',
];
const MAX_FREE_SECTORS = 2;

const MARKET_OPTIONS = [
  { key: 'all', label: 'כל המניות', meta: '~516', color: '#06B6D4' },
  { key: 'sp500', label: 'S&P 500', meta: '500', color: '#22C55E' },
  { key: 'nasdaq100', label: 'NASDAQ 100', meta: '100', color: '#3B82F6' },
  { key: 'sectors', label: 'לפי סקטור', meta: '5 לכל סקטור', color: '#F59E0B' },
];

export default function MAScannerPage({
  onSignIn,
  onCreateAccount,
  onUpgrade,
  onTrialEnded,
  isInWatchlist,
  toggleWatchlistTicker,
  alertLevels,
  promptCreateAlert,
  pushSupported,
  pushEnabled,
  pushBusy,
  pushError,
  onEnablePush,
}) {
  useSeo({
    title: 'סורק ממוצעים נעים | Capital Flow',
    description:
      'איתור מניות שקרובות לממוצע הנע של 9, 20, 50 או 150 ימים, בגרף יומי או שבועי. הנתונים עשויים להיות מעוכבים או חלקיים.',
    path: '/ma',
  });
  const { getToken, user } = useAuth();
  // Trial users receive the same scanner surface as Elite for the duration
  // of the seven-day trial; the backend remains authoritative for quota.
  const isPremium = !!(user && (user.is_premium || user.elite_access));

  const [ma, setMa] = useState(20);
  const [distance, setDistance] = useState(2);
  const [timeframe, setTimeframe] = useState('1d');
  const [market, setMarket] = useState('all');
  const [selectedSectors, setSelectedSectors] = useState([]);

  const [sortField, setSort] = useState('maDistance');
  const [sortDir, setSortDir] = useState('asc');
  const [dirFilter, setDirFilter] = useState('all');

  const { scanMeta, setScanMeta, refreshQuota } = useScanQuota();

  const {
    results,
    loading,
    progress,
    error,
    setError,
    dataStatus,
    resultParams,
    scanTime,
    dataAsOf,
    startScan: runScan,
  } = useMovingAverageScan({
    user,
    getToken,
    setScanMeta,
    refreshQuota,
    onTrialEnded,
    isPremium,
  });

  useEffect(() => {
    refreshQuota();
  }, [refreshQuota]);

  function toggleSector(s) {
    setSelectedSectors((prev) => {
      if (prev.includes(s)) return prev.filter((x) => x !== s);
      if (!isPremium && prev.length >= MAX_FREE_SECTORS) return prev;
      return [...prev, s];
    });
  }

  function startScan() {
    runScan({ ma, distance, timeframe, market, selectedSectors }, scanLimitReached);
  }

  function handleSort(f) {
    setSortDir(sortField === f ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc');
    setSort(f);
  }

  const filtered = (results || []).filter((r) => {
    if (dirFilter !== 'all' && r.direction !== dirFilter) return false;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    const av = a[sortField] ?? 0,
      bv = b[sortField] ?? 0;
    if (typeof av === 'string') return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    return sortDir === 'asc' ? av - bv : bv - av;
  });

  const starBtn = (symbol) => {
    const starred = isInWatchlist(symbol);
    return React.createElement(
      'button',
      {
        className: 'star-btn' + (starred ? ' starred' : ''),
        onClick: (e) => {
          e.stopPropagation();
          toggleWatchlistTicker(symbol);
        },
        title: starred ? 'הסרה מרשימת המעקב' : 'הוספה לרשימת המעקב',
        'aria-label': starred ? 'הסרה מרשימת המעקב' : 'הוספה לרשימת המעקב',
      },
      React.createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: 14,
          height: 14,
          fill: starred ? 'var(--accent)' : 'none',
          stroke: starred ? 'var(--accent)' : 'var(--text-3)',
          strokeWidth: 2,
        },
        React.createElement('polygon', {
          points: '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2',
        })
      )
    );
  };

  const chartBtn = (symbol) =>
    React.createElement(
      'a',
      {
        className: 'chart-open-btn',
        href: 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(symbol),
        target: '_blank',
        rel: 'noopener noreferrer',
        title: 'פתיחה ב-TradingView',
        'aria-label': 'פתיחה ב-TradingView',
        onClick: (e) => e.stopPropagation(),
      },
      React.createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: 14,
          height: 14,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        React.createElement('path', { d: 'M3 3v18h18' }),
        React.createElement('path', { d: 'M18.7 8l-5.1 5.1-4-4L3 15.6' })
      )
    );

  const alertBtn = (symbol, price) => {
    const level = alertLevels && alertLevels[symbol];
    return React.createElement(
      'button',
      {
        className: 'alert-create-btn' + (level ? ' active' : ''),
        onClick: (e) => {
          e.stopPropagation();
          promptCreateAlert(symbol, price);
        },
        title: level ? 'התראה מוגדרת ב-' + alertLevelLabel(level) + ' — לחיצה לעריכה' : 'יצירת התראה',
      },
      React.createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: 14,
          height: 14,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        React.createElement('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }),
        React.createElement('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' })
      )
    );
  };

  const TH = ({ label, field, hint }) =>
    React.createElement(
      'th',
      {
        className: sortField === field ? 'active' : '',
        onClick: () => handleSort(field),
      },
      label,
      hint && React.createElement(TermHint, { term: hint }),
      sortField === field && React.createElement('span', { className: 'sort-icon' }, sortDir === 'asc' ? '▲' : '▼')
    );

  const scanLimitReached = !isPremium && categoryQuota(scanMeta, 'maScanner').exhausted;
  const isLocked = !user;

  const resultAverage = resultParams?.ma ? `SMA${resultParams.ma}` : 'ממוצע נע';
  const resultMarket = MARKET_OPTIONS.find((m) => m.key === resultParams?.market);
  const resultTitle = resultParams
    ? `קרבה ל-${resultAverage} - ±${resultParams.distance}% (${resultParams.interval === '1d' ? 'יומי' : 'שבועי'})` +
      (resultMarket ? ` · ${resultMarket.label}` : '')
    : 'תוצאות סריקת ממוצעים נעים';
  const noResultsText =
    dataStatus === 'unavailable'
      ? 'נתוני שוק מאומתים אינם זמינים כרגע. אפשר לנסות שוב בעוד כמה דקות.'
      : dataStatus === 'partial'
        ? 'לא נמצאו תוצאות מתאימות בנתונים הזמינים. אפשר לנסות שוב בהמשך.'
        : distance < 2
          ? 'אין מניות במרחק הזה מהממוצע. אפשר להרחיב את המרחק ל-±2% או לבחור ממוצע נע אחר.'
          : 'אין מניות שעומדות בתנאים כרגע. אפשר לבחור ממוצע נע אחר, טווח זמן שבועי או קבוצת מניות רחבה יותר.';

  // Guests can see every filter at full strength — touching any of them
  // (instead of hitting a persistent "sign in" banner up front) is what
  // triggers the auth prompt, so the panel reads as a real product on
  // first look rather than a locked demo.
  function guarded(fn) {
    return function () {
      if (isLocked) {
        onSignIn();
        return;
      }
      fn.apply(null, arguments);
    };
  }

  return React.createElement(
    'div',
    { className: 'page-content' },

    // ── Header ──────────────────────────────────────────────────────────────
    React.createElement(
      'div',
      { className: 'flow-header' },
      React.createElement('div', null, React.createElement('h2', { className: 'flow-title' }, 'סורק ממוצעים נעים')),
      React.createElement(
        'div',
        { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        !isLocked &&
          React.createElement(
            'button',
            {
              className: 'scan-btn',
              onClick: startScan,
              disabled: loading,
            },
            loading
              ? React.createElement(
                  React.Fragment,
                  null,
                  React.createElement('div', { className: 'spinner' }),
                  ' סורקים...'
                )
              : results
                ? 'סריקה נוספת'
                : 'התחלת סריקת ממוצעים'
          ),
        React.createElement(ScheduleScan, {
          scanType: 'maScanner',
          user,
          onUpgrade,
          onSignIn,
          pushSupported,
          pushEnabled,
          pushBusy,
          pushError,
          onEnablePush,
        })
      )
    ),

    // ── Controls panel ───────────────────────────────────────────────────────
    !results && !loading && React.createElement(MaHighlights),
    React.createElement(
      'div',
      { className: 'ma-controls' },

      // Moving Average
      React.createElement(
        'div',
        { className: 'ma-ctrl-group' },
        React.createElement(
          'span',
          { className: 'ma-ctrl-label' },
          'ממוצע נע',
          React.createElement(TermHint, { term: 'movingAverage' })
        ),
        React.createElement(
          'div',
          { className: 'ma-ctrl-btns' },
          MA_OPTIONS.map((v) =>
            React.createElement(
              'button',
              {
                key: v,
                className: 'ma-ctrl-btn' + (ma === v ? ' active' : ''),
                onClick: guarded(() => setMa(v)),
                disabled: loading,
              },
              `SMA${v}`
            )
          )
        )
      ),

      // Distance
      React.createElement(
        'div',
        { className: 'ma-ctrl-group' },
        React.createElement(
          'span',
          { className: 'ma-ctrl-label' },
          'מרחק',
          React.createElement(TermHint, { term: 'maDistance' })
        ),
        React.createElement(
          'div',
          { className: 'ma-ctrl-btns' },
          DISTANCE_OPTIONS.map((v) =>
            React.createElement(
              'button',
              {
                key: v,
                className: 'ma-ctrl-btn' + (distance === v ? ' active' : ''),
                onClick: guarded(() => setDistance(v)),
                disabled: loading,
              },
              `±${v}%`
            )
          )
        )
      ),

      // Timeframe
      React.createElement(
        'div',
        { className: 'ma-ctrl-group' },
        React.createElement('span', { className: 'ma-ctrl-label' }, 'טווח זמן'),
        React.createElement(
          'div',
          { className: 'ma-ctrl-btns' },
          React.createElement(
            'button',
            {
              className: 'ma-ctrl-btn' + (timeframe === '1d' ? ' active' : ''),
              onClick: guarded(() => setTimeframe('1d')),
              disabled: loading,
            },
            'יומי'
          ),
          React.createElement(
            'button',
            {
              className: 'ma-ctrl-btn' + (timeframe === '1wk' ? ' active' : ''),
              onClick: guarded(() => setTimeframe('1wk')),
              disabled: loading,
            },
            'שבועי'
          )
        )
      ),

      // Direction
      React.createElement(
        'div',
        { className: 'ma-ctrl-group' },
        React.createElement('span', { className: 'ma-ctrl-label' }, 'כיוון'),
        React.createElement(
          'div',
          { className: 'ma-ctrl-btns' },
          ['all', 'above', 'below'].map((d) =>
            React.createElement(
              'button',
              {
                key: d,
                className: 'ma-ctrl-btn' + (dirFilter === d ? ' active' : ''),
                onClick: guarded(() => setDirFilter(d)),
                disabled: loading,
              },
              d === 'all' ? 'הכל' : d === 'above' ? '▲ מעל' : '▼ מתחת'
            )
          )
        )
      ),

      // Market
      React.createElement(
        'div',
        { className: 'ma-ctrl-group ma-ctrl-group-wide' },
        React.createElement('span', { className: 'ma-ctrl-label' }, 'קבוצת מניות'),
        React.createElement(
          'div',
          { className: 'ma-ctrl-btns' },
          MARKET_OPTIONS.map((opt) =>
            React.createElement(
              'button',
              {
                key: opt.key,
                className: 'ma-ctrl-btn ma-market-btn' + (market === opt.key ? ' active' : ''),
                style: market === opt.key ? { '--market-color': opt.color } : undefined,
                onClick: guarded(() => {
                  setMarket(opt.key);
                  if (opt.key !== 'sectors') setSelectedSectors([]);
                }),
                disabled: loading,
              },
              React.createElement('span', null, opt.label)
            )
          )
        )
      ),

      // Usage counter — premium tier only; the free trial is never advertised
      // up front, only surfaced via the upgrade modal once it's exhausted.
      !isPremium &&
        scanMeta &&
        scanMeta.tier === 'premium' &&
        React.createElement(
          'div',
          { className: 'ma-usage' },
          React.createElement(
            'div',
            { className: 'ma-usage-bar-wrap' },
            React.createElement('div', {
              className: 'ma-usage-bar',
              style: { width: ((scanMeta.premium ? scanMeta.premium.used : 0) / 5) * 100 + '%' },
            })
          ),
          React.createElement('span', { className: 'ma-usage-label' }, categoryQuota(scanMeta, 'maScanner').label)
        ),

      isLocked &&
        React.createElement(
          'div',
          { className: 'ma-guest-overlay' },
          React.createElement(
            'div',
            { className: 'empty-rich-card empty-rich-guest-card ma-guest-card' },
            React.createElement(
              'div',
              { className: 'empty-rich-icon' },
              React.createElement('img', { src: '/icon-192.png', alt: '' })
            ),
            React.createElement('span', { className: 'empty-rich-kicker' }, 'סריקה בכל השוק'),
            React.createElement('h3', null, 'מוצאים מניות ברגע התנועה.'),
            React.createElement('p', null, 'פותחים חשבון וסורקים מאות מניות לפי ממוצע נע, סקטור וטווח זמן.'),
            React.createElement(
              'div',
              { className: 'empty-rich-pills' },
              React.createElement('span', { className: 'empty-rich-pill' }, 'SMA 9 / 20 / 50 / 150'),
              React.createElement('span', { className: 'empty-rich-pill' }, 'יומי ושבועי'),
              React.createElement('span', { className: 'empty-rich-pill' }, '500+ מניות')
            ),
            React.createElement(
              'button',
              { className: 'empty-rich-cta', onClick: onCreateAccount || onSignIn },
              'פתיחת חשבון ',
              React.createElement('span', { 'aria-hidden': 'true' }, '←')
            ),
            React.createElement(
              'div',
              { className: 'empty-rich-signin' },
              React.createElement('span', null, 'כבר יש לך חשבון?'),
              ' ',
              React.createElement('button', { type: 'button', onClick: onSignIn }, 'התחברות')
            )
          )
        )
    ),

    // ── Sector grid (only when "לפי סקטור" selected) ─────────────────────────
    !isLocked &&
      market === 'sectors' &&
      React.createElement(
        'div',
        { className: 'ma-sector-grid-wrap' },
        React.createElement(
          'div',
          { className: 'sector-grid-header' },
          React.createElement('span', null, 'בחירת סקטורים'),
          selectedSectors.length > 0 &&
            React.createElement(
              'button',
              {
                className: 'sector-clear',
                onClick: () => setSelectedSectors([]),
              },
              'ניקוי הכל'
            )
        ),
        React.createElement('p', { className: 'sector-grid-subtitle' }, '5 המניות הגדולות בכל סקטור'),
        React.createElement(
          'div',
          { className: 'sector-grid' },
          ALL_SECTORS.map((s) => {
            const active = selectedSectors.includes(s);
            const locked = !isPremium && !active && selectedSectors.length >= MAX_FREE_SECTORS;
            return React.createElement(
              'button',
              {
                key: s,
                className: 'sector-card' + (active ? ' active' : '') + (locked ? ' locked' : ''),
                onClick: () => !locked && toggleSector(s),
                style: locked ? { opacity: 0.4 } : undefined,
              },
              React.createElement('div', { className: 'sector-card-glow' }),
              React.createElement('div', { className: 'sector-card-name' }, sectorName(s))
            );
          })
        ),
        selectedSectors.length === 0 &&
          React.createElement(
            'div',
            { className: 'sector-hint' },
            'לא נבחרו סקטורים — ייסרקו 5 המניות המובילות בכל הסקטורים'
          ),
        !isPremium &&
          React.createElement(
            'div',
            { className: 'sector-hint' },
            'במסלול החינמי אפשר לבחור עד ' + MAX_FREE_SECTORS + ' סקטורים. לשינוי המסלול בוחרים שדרוג.'
          )
      ),

    // ── Scan limit banner ────────────────────────────────────────────────────
    scanLimitReached &&
      React.createElement(
        'div',
        { className: 'ma-limit-banner' },
        React.createElement('div', { className: 'ma-limit-icon' }, '🔒'),
        React.createElement(
          'div',
          null,
          React.createElement('div', { className: 'ma-limit-title' }, 'הגעת למגבלת הסריקות'),
          React.createElement(
            'div',
            { className: 'ma-limit-sub' },
            scanMeta && scanMeta.tier === 'premium'
              ? 'השתמשת בכל חמש הסריקות. המכסה מתחדשת תוך 24 שעות. במסלול Elite הסריקות ללא הגבלה.'
              : 'תקופת הניסיון הסתיימה. Premium כולל עד חמש סריקות ב-24 שעות. Elite כולל סריקות והתראות ללא הגבלה.'
          )
        )
      ),

    // ── Scan loader ──────────────────────────────────────────────────────────
    loading &&
      progress &&
      React.createElement(ScanLoader, {
        label: progress.phase === 1 ? 'בודקים מניות' : 'מחשבים ממוצעים נעים',
        matches: progress.found || 0,
        statusMessages: [
          'משווים מחירים לממוצעים הנעים…',
          'בודקים התאמות בכל הסקטורים…',
          'מחפשים מניות בטווח המרחק שבחרת…',
          'בודקים נתוני מסחר יומיים ושבועיים…',
        ],
      }),

    // ── Error ────────────────────────────────────────────────────────────────
    error &&
      React.createElement(
        'div',
        { className: 'error-bar error-bar-action' },
        React.createElement(
          'div',
          { className: 'error-bar-content' },
          React.createElement('span', null, friendlyError(error))
        ),
        React.createElement(
          'div',
          { className: 'error-bar-actions' },
          React.createElement('button', { className: 'error-retry-btn', onClick: startScan }, 'ניסיון נוסף'),
          React.createElement('button', { className: 'error-dismiss-btn', onClick: () => setError(null) }, 'סגירה')
        )
      ),

    // ── Results ──────────────────────────────────────────────────────────────
    results &&
      React.createElement(
        React.Fragment,
        null,
        React.createElement(
          'div',
          { className: 'table-card signal-rail-results' },
          React.createElement(
            'div',
            { className: 'table-bar' },
            React.createElement(
              'div',
              null,
              React.createElement('h2', null, resultTitle),
              React.createElement(
                'span',
                { className: 'table-bar-sub' },
                sorted.length +
                  ' תוצאות' +
                  (filtered.length < results.length ? ` · ${results.length - filtered.length} סוננו` : '')
              )
            ),
            !loading &&
              sorted.length > 0 &&
              React.createElement(ShareScanResults, {
                report: {
                  type: 'movingAverage',
                  title: resultTitle,
                  rows: sorted,
                  scanTime,
                  dataAsOf,
                  dataStatus,
                  averageLabel: resultAverage,
                },
              })
          ),

          dataStatus &&
            dataStatus !== 'complete' &&
            React.createElement(
              'div',
              { className: 'data-status-banner ' + dataStatus, role: 'status' },
              dataStatus === 'unavailable'
                ? 'נתוני השוק אינם זמינים כרגע. אפשר לנסות שוב בעוד כמה דקות.'
                : 'הנתונים עשויים להיות מעוכבים או חלקיים. יש לבדוק אותם באופן עצמאי.'
            ),

          React.createElement(MobileResultSort, {
            options: [
              { value: 'symbol', label: 'סימול' },
              { value: 'name', label: 'שם' },
              { value: 'price', label: 'מחיר' },
              { value: 'maValue', label: resultAverage },
              { value: 'maDistance', label: 'מרחק' },
            ],
            value: sortField,
            direction: sortDir,
            onSort: handleSort,
          }),

          // Mobile cards — the desktop <table> is hidden below 768px (global
          // rule), so results need a dedicated mobile layout or they'd just
          // vanish with no results visible and no error.
          React.createElement(
            'div',
            { className: 'mobile-cards mobile-result-list ma-result-list' },
            sorted.length === 0
              ? React.createElement(
                  'div',
                  { className: 'empty', style: { padding: '32px 20px' } },
                  React.createElement('p', null, noResultsText)
                )
              : sorted.map((r, i) => {
                  const isAbove = r.direction === 'above';
                  const distanceValue = Number(r.maDistance);
                  const distAbs = Number.isFinite(distanceValue) ? Math.abs(distanceValue) : Infinity;
                  const distColor = distAbs < 0.5 ? 'var(--accent)' : isAbove ? 'var(--green)' : 'var(--red)';
                  return React.createElement(
                    'div',
                    { key: r.symbol, className: 'mobile-card mobile-result-card ma-result-card' },
                    React.createElement(
                      'div',
                      { className: 'mobile-card-top' },
                      React.createElement(
                        'div',
                        {
                          className: 'mobile-card-identity',
                          style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
                        },
                        starBtn(r.symbol),
                        React.createElement('span', { className: 'mobile-card-ticker' }, r.symbol),
                        r.name && React.createElement('span', { className: 'mobile-card-name' }, r.name)
                      ),
                      React.createElement(
                        'div',
                        {
                          className: 'mobile-card-actions',
                          style: { display: 'flex', alignItems: 'center', gap: 4, flex: '0 0 auto' },
                        },
                        chartBtn(r.symbol),
                        alertBtn(r.symbol, r.price),
                        React.createElement('span', { className: 'mobile-card-rank' }, '#' + (i + 1))
                      )
                    ),
                    React.createElement(
                      'div',
                      { className: 'mobile-result-card-quote' },
                      React.createElement(
                        'div',
                        { className: 'mobile-result-card-quote-item' },
                        React.createElement('span', { className: 'mobile-result-card-label' }, 'מחיר'),
                        React.createElement(
                          'span',
                          { className: 'mobile-card-price', dir: 'ltr' },
                          formatPrice(r.price)
                        )
                      ),
                      React.createElement(
                        'div',
                        { className: 'mobile-result-card-quote-item mobile-result-card-quote-item-end' },
                        React.createElement('span', { className: 'mobile-result-card-label' }, 'מרחק'),
                        React.createElement(
                          'span',
                          { className: 'mobile-card-change', style: { color: distColor }, dir: 'ltr' },
                          formatChange(r.maDistance)
                        )
                      )
                    ),
                    React.createElement(
                      'div',
                      { className: 'mobile-result-card-grid ma-result-card-grid' },
                      React.createElement(
                        'div',
                        { className: 'mobile-result-card-stat mobile-result-card-stat-wide' },
                        React.createElement('span', { className: 'mobile-result-card-label' }, resultAverage),
                        React.createElement(
                          'span',
                          { className: 'mobile-result-card-value', dir: 'ltr' },
                          formatPrice(r.maValue)
                        )
                      )
                    )
                  );
                })
          ),

          React.createElement(
            'div',
            { className: 'table-wrap' },
            React.createElement(
              'table',
              { className: 'results-table ma-results-table' },
              React.createElement(
                'thead',
                null,
                React.createElement(
                  'tr',
                  null,
                  React.createElement('th', { className: 'result-rank-col' }, '#'),
                  React.createElement(TH, { label: 'סימול', field: 'symbol' }),
                  React.createElement(TH, { label: 'שם', field: 'name' }),
                  React.createElement(TH, { label: 'מחיר', field: 'price' }),
                  React.createElement(TH, { label: resultAverage, field: 'maValue' }),
                  React.createElement(TH, { label: 'מרחק (%)', field: 'maDistance', hint: 'maDistance' }),
                  React.createElement('th', { className: 'result-actions-col' })
                )
              ),
              React.createElement(
                'tbody',
                null,
                sorted.length === 0
                  ? React.createElement(
                      'tr',
                      null,
                      React.createElement(
                        'td',
                        {
                          colSpan: 7,
                          style: {
                            textAlign: 'center',
                            padding: '32px',
                            color: 'var(--text-2)',
                            fontFamily: 'var(--mono)',
                            fontSize: 12,
                          },
                        },
                        noResultsText
                      )
                    )
                  : sorted.map((r, i) => {
                      const isAbove = r.direction === 'above';
                      const distanceValue = Number(r.maDistance);
                      const distAbs = Number.isFinite(distanceValue) ? Math.abs(distanceValue) : Infinity;
                      const distColor = distAbs < 0.5 ? 'var(--accent)' : isAbove ? 'var(--green)' : 'var(--red)';
                      return React.createElement(
                        'tr',
                        { key: r.symbol, className: 'flow-row' },
                        React.createElement('td', { className: 'col-rank' }, i + 1),
                        React.createElement(
                          'td',
                          { className: 'col-ticker' },
                          React.createElement('div', { className: 'ticker-cell' }, starBtn(r.symbol), r.symbol)
                        ),
                        React.createElement('td', { className: 'col-name' }, r.name || '—'),
                        React.createElement('td', { dir: 'ltr' }, formatPrice(r.price)),
                        React.createElement(
                          'td',
                          { style: { fontFamily: 'var(--mono)', fontSize: 12 }, dir: 'ltr' },
                          formatPrice(r.maValue)
                        ),
                        React.createElement(
                          'td',
                          null,
                          React.createElement(
                            'span',
                            { className: 'ma-distance-cell', style: { color: distColor }, dir: 'ltr' },
                            formatChange(r.maDistance)
                          )
                        ),
                        React.createElement(
                          'td',
                          { className: 'result-row-actions' },
                          React.createElement(
                            'div',
                            { className: 'result-row-actions-inner' },
                            chartBtn(r.symbol),
                            alertBtn(r.symbol, r.price)
                          )
                        )
                      );
                    })
              )
            )
          )
        )
      )
  );
}
