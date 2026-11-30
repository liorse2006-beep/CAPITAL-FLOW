import React, { useState, useEffect, useRef } from 'react';
import ScanLoader from '../shared/ScanLoader';
import ScheduleScan from '../shared/ScheduleScan';
import ElectricBorder from '../shared/ElectricBorder';
import SectorPickerModal from './SectorPickerModal';
import useSmoothProgress from '../../hooks/useSmoothProgress';
import MobileResultSort from '../shared/MobileResultSort';
import ShareScanResults from '../shared/ShareScanResults';
import TermHint from '../shared/TermHint';
import { VolumeHighlights } from '../shared/MarketHighlights';
import { fmt, friendlyError, alertLevelLabel, formatPrice, formatRatio, formatChange } from '../../utils/format';
import useSeo from '../../hooks/useSeo';
import { sectorName } from '../../utils/marketCopy';

function EarlierMatch({ row }) {
  if (!row.previousMatch) return null;
  const observed = new Date(row.quoteAsOf);
  return (
    <span className="earlier-scan-match">
      התאמה מסריקה קודמת
      {row.quoteAsOf && Number.isFinite(observed.getTime()) && (
        <time dateTime={row.quoteAsOf}>
          {' · ' +
            observed.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}
        </time>
      )}
    </span>
  );
}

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

const SCAN_MODE_OPTIONS = [
  {
    mode: 'all',
    color: '#06B6D4',
    rgb: '6, 182, 212',
    label: 'סריקה מלאה',
    desc: 'S&P 500, נאסד"ק 100 וכל הסקטורים יחד',
    icon: (
      <svg
        viewBox="0 0 24 24"
        width="24"
        height="24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
    ),
  },
  {
    mode: 'sp500',
    color: '#22C55E',
    rgb: '34, 197, 94',
    label: 'S&P 500',
    desc: '500 החברות הציבוריות הגדולות בארה"ב',
    icon: (
      <svg
        viewBox="0 0 24 24"
        width="24"
        height="24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 9h.01M15 9h.01M9 13h.01M15 13h.01" />
      </svg>
    ),
  },
  {
    mode: 'nasdaq100',
    color: '#3B82F6',
    rgb: '59, 130, 246',
    label: 'NASDAQ 100',
    desc: '100 החברות המובילות בנאסד"ק',
    icon: (
      <svg
        viewBox="0 0 24 24"
        width="24"
        height="24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
  },
  {
    mode: 'sectors',
    color: '#F59E0B',
    rgb: '245, 158, 11',
    label: 'לפי סקטור',
    desc: 'בוחרים סקטורים — חמש מניות מובילות בכל סקטור',
    icon: (
      <svg
        viewBox="0 0 24 24"
        width="24"
        height="24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 2v10l7 4" />
        <path d="M12 12l-7 4" />
      </svg>
    ),
  },
];

function isMarketOpenNow() {
  const now = new Date();
  const et = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const day = et.getDay();
  const mins = et.getHours() * 60 + et.getMinutes();
  return day !== 0 && day !== 6 && mins >= 570 && mins < 960;
}

function TH({ label, field, hint, sortField, sortDir, isPremium, onSort, onSortReset }) {
  return (
    <th
      className={sortField === field ? 'active' : ''}
      onClick={() => isPremium && onSort(field)}
      onDoubleClick={() => isPremium && onSortReset()}
      style={isPremium ? {} : { cursor: 'default' }}
    >
      {label}
      {hint && <TermHint term={hint} />}
      {sortField === field && isPremium && <span className="sort-icon">{sortDir === 'asc' ? '▲' : '▼'}</span>}
    </th>
  );
}

export default function ScannerPage({
  scanning,
  progress,
  liveResults,
  error,
  setError,
  startScan,
  isPremium,
  isElite,
  setShowUpgradeModal,
  results,
  setResults,
  setScanTime,
  scanMode,
  setScanMode,
  selectedSectors,
  setSelectedSectors,
  toggleSector,
  minRatio,
  setMinRatio,
  minCap,
  setMinCap,
  minVol,
  setMinVol,
  showPresetPanel,
  setShowPresetPanel,
  presetName,
  setPresetName,
  savePreset,
  presets,
  loadPreset,
  deletePreset,
  marketClosed,
  scanTime,
  scanDataStatus,
  scanDataAsOf,
  fromCache,
  cacheAge,
  restoredFromLastScan,
  sorted,
  sortField,
  sortDir,
  handleSort,
  handleSortDoubleClick,
  alertLevels,
  promptCreateAlert,
  isInWatchlist,
  toggleWatchlistTicker,
  scanMeta,
  maxFreeSectors,
  maxPremiumSectors,
  sectorLimit,
  user,
  onUpgrade,
  onSignIn,
  openChart,
  onCreateAccount,
  pushSupported,
  pushEnabled,
  pushBusy,
  pushError,
  onEnablePush,
}) {
  useSeo({
    title: 'זיהוי נפח חריג | Capital Flow',
    description:
      'סריקת מניות S&P 500 ונאסד"ק 100 לפי נפח מסחר חריג, עם סינון לפי יחס נפח, שווי שוק ונפח מינימלי. הנתונים עשויים להיות מעוכבים; לצורכי לימוד בלבד.',
    path: '/scanner',
  });
  const [currentTime, setCurrentTime] = useState(null);
  const [showSectorModal, setShowSectorModal] = useState(false);
  // "Try a lower ratio" from the empty state: change the filter, then run the
  // scan once the new value is in place.
  const relaxPending = useRef(false);
  useEffect(() => {
    if (!relaxPending.current || scanning) return;
    relaxPending.current = false;
    startScan();
  }, [minRatio, scanning, startScan]);
  const relaxedRatio = Number(minRatio) > 1.2 ? '1.2' : null;

  useEffect(() => {
    const updateCurrentTime = () => setCurrentTime(new Date());
    updateCurrentTime();
    const timer = window.setInterval(updateCurrentTime, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const lastCount = results ? results.length : null;
  const mktOpen = isMarketOpenNow();
  const rawProgressPct = progress && progress.total ? (progress.processed / progress.total) * 100 : 0;
  const displayProgressPct = useSmoothProgress(rawProgressPct, scanning && !!progress);
  // Free-tier users get full filter access during their 7-day trial, same
  // as premium — only locked once the trial has actually ended.
  const trialActive = !!(scanMeta && scanMeta.free && scanMeta.free.trialActive);
  const filtersUnlocked = isPremium || trialActive;
  function goToUpgrade() {
    setShowUpgradeModal(true);
  }

  function handleChart(symbol, name, event) {
    event.stopPropagation();
    if (!isPremium || !openChart) {
      goToUpgrade();
      return;
    }
    openChart(symbol, name);
  }

  // The results table's remaining per-row actions (Chart/Alert) are icon-only,
  // no text — this one-time legend explains them
  // the first time a table is ever shown, then never appears again
  // (localStorage flag, not per-session).
  const [showActionHint, setShowActionHint] = useState(function () {
    try {
      return !localStorage.getItem('vs_action_hint_seen');
    } catch {
      return true;
    }
  });
  function dismissActionHint() {
    setShowActionHint(false);
    try {
      localStorage.setItem('vs_action_hint_seen', '1');
    } catch {
      // This optional preference must never block the scanner or its controls.
    }
  }

  return (
    <div className="page-content">
      {/* Scanning: Radar + תוצאות הסריקה Feed */}
      {scanning && progress && (
        <div className="scan-live-wrap">
          <div className="scan-radar-section">
            <div className="scan-radar">
              <div className="radar-ring ring-1" />
              <div className="radar-ring ring-2" />
              <div className="radar-ring ring-3" />
              <div className="radar-sweep" />
              {liveResults.length > 0 &&
                liveResults.slice(-5).map((r, i) => {
                  const angle = ((i * 72 + 30) * Math.PI) / 180;
                  const dist = 25 + (i % 3) * 15;
                  const x = 50 + Math.cos(angle) * dist;
                  const y = 50 + Math.sin(angle) * dist;
                  return (
                    <div key={r.symbol} className="radar-blip" style={{ left: x + '%', top: y + '%' }}>
                      {r.symbol}
                    </div>
                  );
                })}
            </div>
            <div className="radar-info" role="status" aria-live="polite" aria-atomic="true">
              <div className="radar-pct">{displayProgressPct + '%'}</div>
              <div className="scan-progress-mini">
                <div className="scan-progress-track">
                  <div className="scan-progress-fill" style={{ width: displayProgressPct + '%' }} />
                </div>
              </div>
              <div className="radar-stat">סורקים את השוק...</div>
              <div className="radar-stat accent">{progress.found + ' volume spike'}</div>
            </div>
          </div>

          <ScanLoader
            label="סריקה מלאה"
            matches={progress.found || 0}
            statusMessages={[
              'סורקים את השוק ומחפשים נפח חריג…',
              'בודקים מחירים ונפחי מסחר…',
              'בודקים פעילות בסקטורים…',
              'משווים לממוצעים היסטוריים…',
            ]}
          />

          {liveResults.length > 0 && (
            <div className="live-feed">
              <div className="live-feed-header">
                <span className="live-dot" />
                <span>תוצאות הסריקה</span>
              </div>
              <div className="live-feed-list">
                {liveResults
                  .slice()
                  .reverse()
                  .map((r) => (
                    <div key={r.symbol} className="live-feed-card">
                      <div className="live-feed-left">
                        <span className="live-feed-sym">{r.symbol}</span>
                        <span className="live-feed-name">{r.name}</span>
                      </div>
                      <div className="live-feed-right">
                        <span className="live-feed-ratio">
                          <bdi dir="ltr">{formatRatio(r.volumeRatio)}</bdi>
                        </span>
                        <span className="live-feed-price">
                          <bdi dir="ltr">{formatPrice(r.price)}</bdi>
                        </span>
                        <span
                          className={
                            r.change == null
                              ? 'live-feed-chg'
                              : r.change >= 0
                                ? 'live-feed-chg up'
                                : 'live-feed-chg down'
                          }
                        >
                          <bdi dir="ltr">{formatChange(r.change)}</bdi>
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="error-bar error-bar-action">
          <div className="error-bar-content">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ flexShrink: 0 }}
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>{friendlyError(error)}</span>
          </div>
          <div className="error-bar-actions">
            {error !== 'Scan already in progress' && (
              <button
                className="error-retry-btn"
                onClick={() => {
                  setError(null);
                  startScan();
                }}
              >
                ניסיון נוסף
              </button>
            )}
            <button className="error-dismiss-btn" onClick={() => setError(null)}>
              סגירה
            </button>
          </div>
        </div>
      )}

      {/* Scan mode selector — shown before scanning, FIRST thing user sees */}
      {!results && !scanning && (
        <div className="scan-mode-wrap">
          <VolumeHighlights onScan={startScan} />
          <div className="scan-mode-header">
            <div className="scan-mode-kicker">סריקת שוק / 01</div>
            <h2 className="scan-mode-title">בחירת מניות לסריקה</h2>
            <p className="scan-mode-sub">בוחרים אילו מניות לסרוק ומחפשים נפח מסחר חריג</p>
          </div>

          <div className="scan-filters-panel">
            <div
              className="scan-filter-group"
              style={{ '--filter-color': '#06B6D4' }}
              onClick={!filtersUnlocked ? goToUpgrade : undefined}
            >
              <label className="scan-filter-label" htmlFor="scan-min-ratio">
                יחס נפח מינימלי
              </label>
              <div className="scan-filter-input-row">
                <input
                  className="scan-filter-input"
                  id="scan-min-ratio"
                  type="number"
                  step="0.5"
                  min="1"
                  value={minRatio}
                  onChange={filtersUnlocked ? (e) => setMinRatio(e.target.value) : undefined}
                  readOnly={!filtersUnlocked}
                />
              </div>
            </div>
            <div
              className="scan-filter-group"
              style={{ '--filter-color': '#22C55E' }}
              onClick={!filtersUnlocked ? goToUpgrade : undefined}
            >
              <label className="scan-filter-label" htmlFor="scan-min-cap">
                שווי שוק מינימלי ($B)
              </label>
              <div className="scan-filter-input-row">
                <input
                  className="scan-filter-input"
                  id="scan-min-cap"
                  type="number"
                  step="0.5"
                  min="0"
                  value={minCap}
                  onChange={filtersUnlocked ? (e) => setMinCap(e.target.value) : undefined}
                  readOnly={!filtersUnlocked}
                />
              </div>
            </div>
            <div
              className="scan-filter-group"
              style={{ '--filter-color': '#F59E0B' }}
              onClick={!filtersUnlocked ? goToUpgrade : undefined}
            >
              <label className="scan-filter-label" htmlFor="scan-min-vol">
                נפח מינימלי
              </label>
              <div className="scan-filter-input-row">
                <input
                  className="scan-filter-input"
                  id="scan-min-vol"
                  type="text"
                  placeholder="1M"
                  value={minVol}
                  onChange={filtersUnlocked ? (e) => setMinVol(e.target.value) : undefined}
                  readOnly={!filtersUnlocked}
                />
              </div>
            </div>

            {/* No universe chosen yet means the full scan; the button is always there. */}
            <div className="scan-filters-actions">
              <button className="scan-btn scan-mode-go" onClick={startScan} disabled={scanning}>
                <svg
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                </svg>
                <span className="scan-mode-go-label">התחל סריקה</span>
              </button>
              <ScheduleScan
                scanType="capitalFlow"
                user={user}
                onUpgrade={onUpgrade}
                onSignIn={onSignIn}
                pushSupported={pushSupported}
                pushEnabled={pushEnabled}
                pushBusy={pushBusy}
                pushError={pushError}
                onEnablePush={onEnablePush}
              />
              {!isPremium && scanMeta && scanMeta.tier === 'premium' && (
                <span className="scan-limit-topbar">
                  {(scanMeta.premium ? scanMeta.premium.left : 5) + '/5 סריקות נותרו היום'}
                </span>
              )}
            </div>
          </div>

          <div className="scan-mode-options-head">
            <span>קבוצות מניות</span>
            <span>{SCAN_MODE_OPTIONS.length + ' סוגי סריקה'}</span>
          </div>
          <div className="scan-mode-options">
            {SCAN_MODE_OPTIONS.map((cfg) => {
              const isActive = scanMode === cfg.mode || (scanMode === null && cfg.mode === 'all');
              return (
                <button
                  key={cfg.mode}
                  className={'scan-mode-card' + (isActive ? ' active' : '')}
                  onClick={() => {
                    setScanMode(cfg.mode);
                    if (cfg.mode === 'sectors') setShowSectorModal(true);
                    else setSelectedSectors([]);
                  }}
                  style={{ '--card-color': cfg.color, '--card-rgb': cfg.rgb }}
                >
                  <div className="scan-mode-glow" />
                  <div className="scan-mode-icon-wrap">{cfg.icon}</div>
                  <div className="scan-mode-label">{cfg.label}</div>
                  <div className="scan-mode-desc">{cfg.desc}</div>
                  {(lastCount !== null || mktOpen) && (
                    <div className="scan-mode-data-strip">
                      {lastCount !== null && (
                        <div className="scan-mode-stat">
                          <span className="scan-mode-stat-label">אחרונה</span>
                          <span
                            className="scan-mode-stat-val"
                            style={{ color: lastCount > 0 ? 'var(--accent)' : 'var(--text-3)' }}
                          >
                            {lastCount + ' תוצאות'}
                          </span>
                        </div>
                      )}
                      {mktOpen && (
                        <div className="scan-mode-stat" style={{ marginInlineStart: 'auto' }}>
                          <div className="scan-mode-live-dot" />
                          <span className="scan-mode-stat-val" style={{ color: 'var(--green)' }}>
                            LIVE
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* "לפי סקטור" opens SectorPickerModal instead of expanding this
              screen — this is just the compact after-the-fact summary. */}
          {scanMode === 'sectors' && (
            <div className="sector-summary-row">
              <span className="sector-summary-text">
                {selectedSectors.length === 0
                  ? 'לא נבחרו סקטורים — ייסרקו 5 המניות המובילות בכל הסקטורים'
                  : selectedSectors.length + ' סקטורים: ' + selectedSectors.map(sectorName).join(', ')}
              </span>
              <button className="sector-clear" onClick={() => setShowSectorModal(true)}>
                שינוי סקטורים
              </button>
            </div>
          )}

          {!user && (
            <div className="scan-guest-overlay" aria-label="סריקת Capital Flow">
              <div className="empty-rich-card empty-rich-guest-card scan-guest-card">
                <div className="empty-rich-icon">
                  <img src="/icon-192.png" alt="" />
                </div>
                <span className="empty-rich-kicker">מודיעין שוק</span>
                <h3>מוצאים את המהלך הבא בשוק.</h3>
                <p>פותחים חשבון, סורקים מאות מניות לפי נפח חריג ורואים איפה הפעילות מתחזקת.</p>
                <div className="empty-rich-pills">
                  <span className="empty-rich-pill">500+ מניות</span>
                  <span className="empty-rich-pill">נפח חריג</span>
                  <span className="empty-rich-pill">פעילות בסקטורים</span>
                </div>
                <button className="empty-rich-cta" onClick={onCreateAccount || onSignIn}>
                  פתיחת חשבון <span aria-hidden="true">←</span>
                </button>
                <div className="empty-rich-signin">
                  <span>כבר יש לך חשבון?</span>{' '}
                  <button type="button" onClick={onSignIn}>
                    התחברות
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Filter strip — only shown after scan completes */}
      {results && !scanning && (
        <div className="filter-strip">
          <div className="filter-chip" onClick={!filtersUnlocked ? goToUpgrade : undefined}>
            <label>יחס נפח מינימלי</label>
            <input
              type="number"
              step="0.5"
              min="1"
              value={minRatio}
              onChange={filtersUnlocked ? (e) => setMinRatio(e.target.value) : undefined}
              readOnly={!filtersUnlocked}
              style={!filtersUnlocked ? { cursor: 'pointer' } : undefined}
            />
          </div>
          <div className="filter-chip" onClick={!filtersUnlocked ? goToUpgrade : undefined}>
            <label>שווי שוק מינימלי ($B)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={minCap}
              onChange={filtersUnlocked ? (e) => setMinCap(e.target.value) : undefined}
              readOnly={!filtersUnlocked}
              style={!filtersUnlocked ? { cursor: 'pointer' } : undefined}
            />
          </div>
          <div className="filter-chip" onClick={!filtersUnlocked ? goToUpgrade : undefined}>
            <label>נפח מינימלי</label>
            <input
              type="text"
              placeholder="1M"
              value={minVol}
              onChange={filtersUnlocked ? (e) => setMinVol(e.target.value) : undefined}
              readOnly={!filtersUnlocked}
              style={{ width: 56, ...(!filtersUnlocked ? { cursor: 'pointer' } : {}) }}
            />
          </div>
          <button
            className={'filter-toggle' + (showPresetPanel ? ' active' : '')}
            onClick={filtersUnlocked ? () => setShowPresetPanel(!showPresetPanel) : goToUpgrade}
            style={{ marginInlineStart: 'auto' }}
          >
            שמירת סינון
          </button>
        </div>
      )}

      {/* Preset panel */}
      {filtersUnlocked && showPresetPanel && (
        <div className="preset-panel">
          <div className="preset-save">
            <input
              type="text"
              placeholder="שם לסינון…"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') savePreset();
              }}
              className="preset-input"
            />
            <button className="preset-save-btn" onClick={savePreset}>
              שמירה
            </button>
          </div>
          {presets.length > 0 && (
            <div className="preset-list">
              {presets.map((p, i) => (
                <div key={i} className="preset-item">
                  <button className="preset-load" onClick={() => loadPreset(p)}>
                    {p.name}
                  </button>
                  <span className="preset-detail">{'Ratio ' + p.minRatio + ' · Market cap $' + p.minCap + 'B'}</span>
                  <button className="preset-del" onClick={() => deletePreset(i)}>
                    {'\xd7'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {results && marketClosed && (
        <div className="last-session-banner">
          <span className="last-session-icon">🕐</span>
          <span>
            המסחר סגור — מוצגים נתוני יום המסחר האחרון
            {scanTime &&
              ' · ' +
                new Date(scanTime).toLocaleDateString('he-IL', { weekday: 'short', month: 'short', day: 'numeric' })}
          </span>
        </div>
      )}

      {results && (
        <>
          <div className="scanner-brand-mark">
            <span className="scanner-brand-word">CAPITAL FLOW</span>
            <ElectricBorder color="#ffd17d" speed={1.5} chaos={0.01} thickness={2} style={{ borderRadius: 16 }}>
              <img src="/home-logo.jpeg" alt="Capital Flow" className="scanner-brand-logo" />
            </ElectricBorder>
            <span className="scanner-brand-word">CAPITAL FLOW</span>
          </div>
          <div className="table-card signal-rail-results">
            <div className="table-bar">
              <div>
                <h2>{sorted.length === 1 ? 'תוצאה אחת' : sorted.length + ' תוצאות'}</h2>
                {scanTime &&
                  currentTime &&
                  (() => {
                    if (scanDataStatus === 'unavailable' && !scanDataAsOf) return null;
                    const freshnessTime = scanDataAsOf || scanTime;
                    const ageMs = currentTime.getTime() - new Date(freshnessTime).getTime();
                    const ageMins = Math.round(ageMs / 60000);

                    // Shared-cache results are normal, expected behavior (see
                    // scan.js's 15-min floor-scan cache) — not an error state,
                    // so this always says so plainly instead of only warning
                    // once the data happens to cross a staleness threshold.
                    // Re-scanning inside that window intentionally returns the
                    // same snapshot; without this label that looks like the
                    // scanner is broken rather than just not-yet-refreshed.
                    // A plain page refresh restores whatever was last scanned
                    // (see App.jsx's /api/last-results effect) rather than
                    // showing a blank screen — without this label that restored
                    // data looks like it came from nowhere, since nothing was
                    // actually re-run.
                    if (restoredFromLastScan) {
                      return (
                        <span
                          className="table-bar-sub table-bar-sub-restored"
                          title="תוצאות מהסריקה האחרונה שלך. לתוצאות עדכניות אפשר להתחיל סריקה חדשה."
                        >
                          {'📋 הסריקה האחרונה: ' +
                            new Date(scanTime).toLocaleString('he-IL') +
                            ' — לסריקה עדכנית יש להתחיל סריקה חדשה'}
                        </span>
                      );
                    }

                    if (fromCache && !marketClosed) {
                      const remain = Math.max(0, 15 - Math.round((cacheAge || 0) / 60));
                      return (
                        <span className="table-bar-sub table-bar-sub-cached" title="הנתונים מתעדכנים כל 15 דקות">
                          {'🔄 סריקה משותפת · רענון הבא בעוד כ-' + (remain <= 0 ? '1' : remain) + ' דקות'}
                        </span>
                      );
                    }

                    const isStale = !marketClosed && ageMins >= 5;
                    return (
                      <span
                        className="table-bar-sub"
                        style={isStale ? { color: 'var(--accent)', fontWeight: 600 } : undefined}
                        title={isStale ? 'ייתכן שהנתונים לא משקפים את הפעילות הנוכחית בשוק' : undefined}
                      >
                        {isStale
                          ? `נתונים מלפני ${ageMins} דקות`
                          : 'נתונים נכון ל-' + new Date(freshnessTime).toLocaleString('he-IL')}
                      </span>
                    );
                  })()}
              </div>
              <div className="table-bar-right">
                {!scanning && sorted.length > 0 && (
                  <ShareScanResults
                    report={{
                      type: 'capitalFlow',
                      title: 'תוצאות סריקת Capital Flow',
                      rows: sorted,
                      scanTime,
                      dataAsOf: scanDataAsOf,
                      dataStatus: scanDataStatus,
                    }}
                  />
                )}
                {!scanning && (
                  <button
                    className="scan-btn table-new-scan-btn"
                    onClick={() => {
                      setResults(null);
                      setScanTime(null);
                    }}
                  >
                    סריקה חדשה
                  </button>
                )}
              </div>
            </div>

            {scanDataStatus && scanDataStatus !== 'complete' && (
              <div className={'data-status-banner ' + scanDataStatus} role="status">
                {scanDataStatus === 'unavailable'
                  ? 'נתוני השוק אינם זמינים כרגע. אפשר לנסות שוב בעוד כמה דקות.'
                  : 'הנתונים עשויים להיות מעוכבים או חלקיים. יש לבדוק אותם באופן עצמאי.'}
              </div>
            )}

            {sorted.length === 0 ? (
              <div className="no-match">
                {scanDataStatus !== 'unavailable' && (
                  <div className="no-match-highlights">
                    <VolumeHighlights />
                  </div>
                )}
                {scanDataStatus === 'unavailable'
                  ? 'נתוני שוק מאומתים אינם זמינים כרגע. אפשר לנסות שוב בעוד כמה דקות.'
                  : scanDataStatus === 'partial'
                    ? 'לא נמצאו תוצאות מתאימות בנתונים הזמינים. אפשר לנסות שוב בהמשך.'
                    : 'אף מניה לא עמדה בתנאי הסינון.'}
                {scanDataStatus !== 'unavailable' && scanDataStatus !== 'partial' && (
                  <div className="no-match-help">
                    <p>
                      {relaxedRatio
                        ? 'אפשר לנסות סף נמוך יותר: יחס נפח 1.2 מוצא יותר מניות שנסחרות מעל הרגיל.'
                        : 'אפשר לנסות קבוצת מניות רחבה יותר, או לחזור מאוחר יותר במהלך יום המסחר.'}
                    </p>
                    {relaxedRatio && filtersUnlocked && (
                      <button
                        type="button"
                        className="no-match-action"
                        onClick={() => {
                          setMinRatio(relaxedRatio);
                          relaxPending.current = true;
                        }}
                      >
                        סריקה עם יחס נפח 1.2
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                <MobileResultSort
                  options={[
                    { value: 'symbol', label: 'סימול' },
                    { value: 'name', label: 'שם' },
                    { value: 'marketCap', label: 'שווי שוק' },
                    { value: 'price', label: 'מחיר' },
                    { value: 'change', label: 'שינוי' },
                    { value: 'volumeRatio', label: 'נפח יחסי' },
                    { value: 'sector', label: 'סקטור' },
                  ]}
                  value={sortField}
                  direction={sortDir}
                  onSort={handleSort}
                />
                {showActionHint && (
                  <div className="action-hint-bar">
                    <span className="action-hint-item">
                      <svg
                        viewBox="0 0 24 24"
                        width="13"
                        height="13"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M3 3v18h18" />
                        <path d="M18.7 8l-5.1 5.1-4-4L3 15.6" />
                      </svg>
                      גרף
                    </span>
                    <span className="action-hint-item">
                      <svg
                        viewBox="0 0 24 24"
                        width="13"
                        height="13"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                      </svg>
                      התראת נפח
                    </span>
                    <button className="action-hint-close" onClick={dismissActionHint} aria-label="סגירה">
                      ×
                    </button>
                  </div>
                )}
                <div className="table-wrap">
                  <table className="results-table scanner-results-table">
                    <thead>
                      <tr>
                        <th className="result-rank-col">#</th>
                        <TH
                          label="סימול"
                          field="symbol"
                          sortField={sortField}
                          sortDir={sortDir}
                          isPremium={isPremium}
                          onSort={handleSort}
                          onSortReset={handleSortDoubleClick}
                        />
                        <TH
                          label="שם"
                          field="name"
                          sortField={sortField}
                          sortDir={sortDir}
                          isPremium={isPremium}
                          onSort={handleSort}
                          onSortReset={handleSortDoubleClick}
                        />
                        <TH
                          label="שווי שוק"
                          hint="marketCap"
                          field="marketCap"
                          sortField={sortField}
                          sortDir={sortDir}
                          isPremium={isPremium}
                          onSort={handleSort}
                          onSortReset={handleSortDoubleClick}
                        />
                        <TH
                          label="מחיר"
                          field="price"
                          sortField={sortField}
                          sortDir={sortDir}
                          isPremium={isPremium}
                          onSort={handleSort}
                          onSortReset={handleSortDoubleClick}
                        />
                        <TH
                          label="שינוי"
                          field="change"
                          sortField={sortField}
                          sortDir={sortDir}
                          isPremium={isPremium}
                          onSort={handleSort}
                          onSortReset={handleSortDoubleClick}
                        />
                        <TH
                          label="RVOL"
                          hint="rvol"
                          field="volumeRatio"
                          sortField={sortField}
                          sortDir={sortDir}
                          isPremium={isPremium}
                          onSort={handleSort}
                          onSortReset={handleSortDoubleClick}
                        />
                        <TH
                          label="סקטור"
                          field="sector"
                          sortField={sortField}
                          sortDir={sortDir}
                          isPremium={isPremium}
                          onSort={handleSort}
                          onSortReset={handleSortDoubleClick}
                        />
                        <th className="result-actions-col"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((r, i) => (
                        <tr key={r.symbol}>
                          <td className="col-rank">{i + 1}</td>
                          <td className="col-ticker">
                            <div className="ticker-cell">
                              <button
                                className={'star-btn' + (isInWatchlist(r.symbol) ? ' starred' : '')}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleWatchlistTicker(r.symbol);
                                }}
                                title={isInWatchlist(r.symbol) ? 'הסרה מרשימת המעקב' : 'הוספה לרשימת המעקב'}
                                aria-label={isInWatchlist(r.symbol) ? 'הסרה מרשימת המעקב' : 'הוספה לרשימת המעקב'}
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  width="14"
                                  height="14"
                                  fill={isInWatchlist(r.symbol) ? 'var(--accent)' : 'none'}
                                  stroke={isInWatchlist(r.symbol) ? 'var(--accent)' : 'var(--text-3)'}
                                  strokeWidth="2"
                                >
                                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                                </svg>
                              </button>
                              <img
                                className="ticker-logo"
                                src={'https://assets.parqet.com/logos/symbol/' + r.symbol + '?format=svg&size=32'}
                                alt=""
                                width={18}
                                height={18}
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                }}
                              />
                              {r.symbol}
                            </div>
                          </td>
                          <td className="col-name" title={r.name}>
                            {r.name}
                            <EarlierMatch row={r} />
                          </td>
                          <td style={{ color: 'var(--text-2)', fontSize: 12 }}>
                            {r.marketCap > 0 ? fmt(r.marketCap) : '—'}
                          </td>
                          <td>
                            <bdi dir="ltr">{formatPrice(r.price)}</bdi>
                          </td>
                          <td className={r.change == null ? '' : r.change >= 0 ? 'col-pos' : 'col-neg'}>
                            <bdi dir="ltr">{formatChange(r.change)}</bdi>
                          </td>
                          <td>
                            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                              {r.rvol && r.rvol > 0 ? (
                                <>
                                  <span className="vol-ratio-pill rvol-active">
                                    <bdi dir="ltr">{formatRatio(r.rvol)}</bdi>
                                  </span>
                                  <div className="rvol-label">RVOL</div>
                                </>
                              ) : (
                                <span
                                  className={
                                    'vol-hero' +
                                    (r.volumeRatio >= 5
                                      ? ' vol-extreme'
                                      : r.volumeRatio >= 3
                                        ? ' vol-high'
                                        : r.volumeRatio >= 2
                                          ? ' vol-moderate'
                                          : '')
                                  }
                                >
                                  <bdi dir="ltr">{formatRatio(r.volumeRatio)}</bdi>
                                </span>
                              )}
                              <span className="vol-stack-mini" title="נפח ממוצע / נפח נוכחי">
                                {fmt(r.avgVolume) + ' / ' + fmt(r.volume)}
                              </span>
                            </div>
                          </td>
                          <td>
                            <span className="sector-chip">{sectorName(r.sector)}</span>
                          </td>
                          <td className="result-row-actions">
                            <div className="result-row-actions-inner">
                              <button
                                className="chart-open-btn"
                                onClick={(e) => handleChart(r.symbol, r.name, e)}
                                title={isPremium ? 'פתיחת גרף מחיר' : 'פתיחת גרפים במסלול בתשלום'}
                                aria-label={isPremium ? 'פתיחת גרף מחיר' : 'פתיחת גרפים במסלול בתשלום'}
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  width="14"
                                  height="14"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <path d="M3 3v18h18" />
                                  <path d="M18.7 8l-5.1 5.1-4-4L3 15.6" />
                                </svg>
                              </button>
                              <button
                                className={'alert-create-btn' + (alertLevels && alertLevels[r.symbol] ? ' active' : '')}
                                disabled={r.previousMatch}
                                onClick={() => promptCreateAlert(r.symbol, r.price)}
                                title={
                                  r.previousMatch
                                    ? 'יש לרענן את ההתאמה לפני הגדרת התראה'
                                    : alertLevels && alertLevels[r.symbol]
                                      ? 'התראה מוגדרת ב-' + alertLevelLabel(alertLevels[r.symbol]) + ' — לחיצה לעריכה'
                                      : 'יצירת התראה'
                                }
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  width="14"
                                  height="14"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Mobile cards */}
                <div className="mobile-cards mobile-result-list scanner-result-list">
                  {sorted.map((r, i) => {
                    const ratioClass =
                      r.volumeRatio >= 5 ? 'ratio-hot' : r.volumeRatio >= 3.5 ? 'ratio-warm' : 'ratio-ok';
                    return (
                      <div key={r.symbol} className={'mobile-card mobile-result-card ' + ratioClass}>
                        <div className="mobile-card-top">
                          <div
                            className="mobile-card-identity"
                            style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}
                          >
                            <button
                              className={'star-btn' + (isInWatchlist(r.symbol) ? ' starred' : '')}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWatchlistTicker(r.symbol);
                              }}
                              title={isInWatchlist(r.symbol) ? 'הסרה מרשימת המעקב' : 'הוספה לרשימת המעקב'}
                              aria-label={isInWatchlist(r.symbol) ? 'הסרה מרשימת המעקב' : 'הוספה לרשימת המעקב'}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="14"
                                height="14"
                                fill={isInWatchlist(r.symbol) ? 'var(--accent)' : 'none'}
                                stroke={isInWatchlist(r.symbol) ? 'var(--accent)' : 'var(--text-3)'}
                                strokeWidth="2"
                              >
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                            </button>
                            <img
                              className="ticker-logo"
                              src={'https://assets.parqet.com/logos/symbol/' + r.symbol + '?format=svg&size=32'}
                              alt=""
                              width={18}
                              height={18}
                              onError={(e) => {
                                e.target.style.display = 'none';
                              }}
                            />
                            <span className="mobile-card-ticker">{r.symbol}</span>
                            <span className="mobile-card-name">{r.name}</span>
                          </div>
                          <div
                            className="mobile-card-actions"
                            style={{ display: 'flex', alignItems: 'center', gap: 4, flex: '0 0 auto' }}
                          >
                            <button
                              className="chart-open-btn"
                              onClick={(e) => handleChart(r.symbol, r.name, e)}
                              title={isPremium ? 'פתיחת גרף מחיר' : 'פתיחת גרפים במסלול בתשלום'}
                              aria-label={isPremium ? 'פתיחת גרף מחיר' : 'פתיחת גרפים במסלול בתשלום'}
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="14"
                                height="14"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M3 3v18h18" />
                                <path d="M18.7 8l-5.1 5.1-4-4L3 15.6" />
                              </svg>
                            </button>
                            <button
                              className={'alert-create-btn' + (alertLevels && alertLevels[r.symbol] ? ' active' : '')}
                              disabled={r.previousMatch}
                              onClick={(e) => {
                                e.stopPropagation();
                                promptCreateAlert(r.symbol, r.price);
                              }}
                              title={
                                r.previousMatch
                                  ? 'יש לרענן את ההתאמה לפני הגדרת התראה'
                                  : alertLevels && alertLevels[r.symbol]
                                    ? 'התראה מוגדרת ב-' + alertLevelLabel(alertLevels[r.symbol]) + ' — לחיצה לעריכה'
                                    : 'יצירת התראה'
                              }
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="12"
                                height="12"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                              </svg>
                            </button>
                            <span className="mobile-card-rank">{'#' + (i + 1)}</span>
                          </div>
                        </div>
                        <EarlierMatch row={r} />
                        <div className="mobile-card-mid">
                          <span className="mobile-card-price">
                            <bdi dir="ltr">{formatPrice(r.price)}</bdi>
                          </span>
                          <span
                            className={'mobile-card-change ' + (r.change == null ? '' : r.change >= 0 ? 'pos' : 'neg')}
                          >
                            <bdi dir="ltr">{formatChange(r.change)}</bdi>
                          </span>
                        </div>
                        <div className="mobile-result-card-grid">
                          <div className="mobile-result-card-stat">
                            <span className="mobile-result-card-label">
                              שווי שוק <TermHint term="marketCap" />
                            </span>
                            <span className="mobile-result-card-value">{r.marketCap > 0 ? fmt(r.marketCap) : '—'}</span>
                          </div>
                          <div className="mobile-result-card-stat">
                            <span className="mobile-result-card-label">
                              RVOL <TermHint term="rvol" />
                            </span>
                            {r.rvol && r.rvol > 0 ? (
                              <span className="vol-ratio-pill rvol-active mobile-result-card-value">
                                <bdi dir="ltr">{formatRatio(r.rvol)}</bdi>
                              </span>
                            ) : (
                              <span
                                className={
                                  'mobile-result-card-value mobile-result-card-ratio' +
                                  (r.volumeRatio >= 5
                                    ? ' vol-extreme'
                                    : r.volumeRatio >= 3
                                      ? ' vol-high'
                                      : r.volumeRatio >= 2
                                        ? ' vol-moderate'
                                        : '')
                                }
                              >
                                <bdi dir="ltr">{formatRatio(r.volumeRatio)}</bdi>
                              </span>
                            )}
                          </div>
                          <div className="mobile-result-card-stat">
                            <span className="mobile-result-card-label">נפח ממוצע</span>
                            <span className="mobile-result-card-value">
                              <bdi dir="ltr">{fmt(r.avgVolume)}</bdi>
                            </span>
                          </div>
                          <div className="mobile-result-card-stat">
                            <span className="mobile-result-card-label">נפח נוכחי</span>
                            <span className="mobile-result-card-value">
                              <bdi dir="ltr">{fmt(r.volume)}</bdi>
                            </span>
                          </div>
                          <div className="mobile-result-card-stat mobile-result-card-stat-wide">
                            <span className="mobile-result-card-label">סקטור</span>
                            <span className="sector-chip">{sectorName(r.sector)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {showSectorModal && (
        <SectorPickerModal
          allSectors={ALL_SECTORS}
          selectedSectors={selectedSectors}
          toggleSector={toggleSector}
          setSelectedSectors={setSelectedSectors}
          onDone={() => setShowSectorModal(false)}
          isElite={isElite}
          isPremium={isPremium}
          maxFreeSectors={maxFreeSectors}
          maxPremiumSectors={maxPremiumSectors}
          sectorLimit={sectorLimit}
        />
      )}
    </div>
  );
}
