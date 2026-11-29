import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import Toast from './components/shared/Toast';
import useSSE from './hooks/useSSE';
import useStreamTicket from './hooks/useStreamTicket';
import useNotificationDeepLink from './hooks/useNotificationDeepLink';
import useScanQuota from './hooks/useScanQuota';
import useResumableScan from './hooks/useResumableScan';
import usePushSubscription from './hooks/usePushSubscription';
import useWatchlist from './hooks/useWatchlist';
import { parseVolInput } from './utils/format';
import { marketSignalNotificationFor } from './utils/marketSignalNotification';
import { categoryQuota } from './utils/quota';
import { hasEliteAccess, hasPremiumFeatureAccess } from './utils/access';
import { restoreWhopReturnScroll } from './utils/checkoutReturn';
import { useAuth } from './context/AuthContext';
import { track } from './analytics';
import PushPermissionPrompt from './components/shared/PushPermissionPrompt';
import InstallPrompt from './components/shared/InstallPrompt';
import { markFirstScanDone } from './utils/promptQueue';
import PilotGate from './components/shared/PilotGate';
import Topbar from './components/shared/Topbar';
import ScheduleScan from './components/shared/ScheduleScan';
import ScannerPage from './components/Scanner/ScannerPage';

/* Code-split: none of these are needed for the very first paint (the default
   "scanner" tab). Splitting them into their own chunks means a user who
   never opens Hot Sectors, MA Scanner, a chart, the policy page, or the
   auth modal never pays to download that code at all. */
const WatchlistPage = lazy(() => import('./components/Watchlist/WatchlistPage'));
const PolicyPage = lazy(() => import('./pages/PolicyPage'));
const AccessibilityStatementPage = lazy(() => import('./pages/AccessibilityStatementPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const UpgradeModal = lazy(() => import('./components/shared/UpgradeModal'));
const TrialEndedModal = lazy(() => import('./components/shared/TrialEndedModal'));
const AlertThresholdModal = lazy(() => import('./components/shared/AlertThresholdModal'));
const MoneyFlow = lazy(() => import('./components/MoneyFlow/MoneyFlow'));
const ChartModal = lazy(() => import('./components/Chart/ChartModal'));
const MAScannerPage = lazy(() => import('./components/MAScanner/MAScannerPage'));
const FundamentalsPage = lazy(() => import('./components/Fundamentals/FundamentalsPage'));
const AuthModal = lazy(() => import('./components/Auth/AuthModal'));
const WelcomeTierModal = lazy(() => import('./components/shared/WelcomeTierModal'));
const ScheduledScanResultsModal = lazy(() => import('./components/shared/ScheduledScanResultsModal'));
const LandingPage = lazy(() => import('./pages/LandingPage?landing-preview-v2'));

/* ── Main App ── */
function App() {
  const {
    user,
    isLoading,
    authLoadError,
    logout,
    login,
    getToken,
    refreshSession,
    authError,
    clearAuthError,
    pendingGoogleToken,
    acceptPilotTerms,
    refreshUser,
  } = useAuth();
  const storageScope = user ? String(user.id) : 'guest';
  const scopedStorageKey = useCallback((name) => name + ':' + storageScope, [storageScope]);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authInitialScreen, setAuthInitialScreen] = useState('login');

  function openAuthModal(screen) {
    setAuthInitialScreen(screen === 'signup' ? 'signup' : 'login');
    setShowAuthModal(true);
  }

  const navigate = useNavigate();
  const landingGetStarted = useCallback(() => navigate('/scanner'), [navigate]);
  const location = useLocation();
  // Derived from the URL rather than its own state — keeps every existing
  // `page === 'x'` / `setPage('x')` call site unchanged while making page
  // navigation a real, bookmarkable, back/forward-able browser route.
  const page = location.pathname === '/' ? 'scanner' : location.pathname.slice(1).split('/')[0];
  function setPage(p) {
    // Keep the public landing page at `/`, but never send a visitor who is
    // already inside the app back to marketing when they choose Capital Flow
    // from the primary navigation. `/scanner` is the bookmarkable scanner
    // route for both guests and signed-in users.
    navigate(p === 'scanner' ? '/scanner' : '/' + p);
  }

  // The page-level control is absent while results are shown, and lazy pages
  // may not have mounted yet. Own the profile dialog here rather than sending
  // a one-shot DOM event to a listener that might not exist.
  const [profileScheduleRequest, setProfileScheduleRequest] = useState(null);
  function openSchedulingFromProfile() {
    const target = page === 'ma' ? 'ma' : page === 'flow' ? 'flow' : 'scanner';
    const scanType = target === 'ma' ? 'maScanner' : target === 'flow' ? 'sectorMoving' : 'capitalFlow';
    setProfileScheduleRequest({ target, scanType, id: Date.now(), ownerId: user?.id });
    if (page !== target) setPage(target);
  }

  // Manual pageview tracking — capture_pageview is off in src/analytics.js
  // specifically so this is the one place it happens, on every route change.
  useEffect(
    function () {
      track('$pageview', { path: location.pathname });
    },
    [location.pathname]
  );
  const [results, setResults] = useState(null);
  const {
    running: scanning,
    progress,
    liveResults,
    error,
    start,
    dismissError,
  } = useResumableScan({
    ownerId: user?.id,
    getToken,
    progressPath: '/api/progress',
    resultsPath: '/api/last-results',
    onComplete(data, restored) {
      setResults(data.results);
      setScanTime(data.scanTime || null);
      setScanDataStatus(data.dataStatus || null);
      setScanDataAsOf(data.dataAsOf || null);
      setMarketClosed(!!data.marketClosed);
      setFromCache(!!data.fromCache);
      setCacheAge(data.cacheAge || 0);
      setRestoredFromLastScan(restored);
      setScanMeta({ tier: data.tier, isPremium: data.isPremium, premium: data.premium, free: data.free });
      if (!restored) {
        track('scan_run', { scanMode: scanMode || 'all', resultCount: data.results.length });
        markFirstScanDone();
      }
    },
    onStartError({ status, data }) {
      if (status === 401) {
        setShowAuthModal(true);
        return true;
      }
      if (data?.code !== 'SCAN_LIMIT') return false;
      if (isPremium) openUpgradeModal();
      else setShowTrialEndedModal(true);
      return true;
    },
  });
  const [selectedSectors, setSelectedSectors] = useState([]);
  const [scanMode, setScanMode] = useState(null);
  var MAX_FREE_SECTORS = 2;
  var MAX_PREMIUM_SECTORS = 5;
  /* Per-tier cap on how many sectors can be scanned in one "By Sector" run —
     Free: 2, Premium: 5, Elite: unlimited. Computed as a function (not a
     plain var) because isElite/isPremium aren't assigned yet at this point
     in the render — called only after they're set, same pattern the rest of
     this component already relies on for closures like toggleSector. */
  function sectorLimit() {
    return eliteAccess ? Infinity : isPremium ? MAX_PREMIUM_SECTORS : MAX_FREE_SECTORS;
  }
  function toggleSector(s) {
    setSelectedSectors(function (prev) {
      if (prev.indexOf(s) >= 0)
        return prev.filter(function (x) {
          return x !== s;
        });
      var limit = sectorLimit();
      if (prev.length >= limit) {
        showToast(
          isPremium
            ? 'ב-Premium אפשר לסרוק עד ' + MAX_PREMIUM_SECTORS + ' סקטורים בכל פעם. ב-Elite אין הגבלה.'
            : 'במסלול החינמי אפשר לסרוק עד ' + MAX_FREE_SECTORS + ' סקטורים בכל פעם. אפשר לשדרג כדי לבחור עוד.'
        );
        return prev;
      }
      return prev.concat([s]);
    });
  }
  const [scanTime, setScanTime] = useState(null);
  const [scanDataStatus, setScanDataStatus] = useState(null);
  const [scanDataAsOf, setScanDataAsOf] = useState(null);
  const [marketClosed, setMarketClosed] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [cacheAge, setCacheAge] = useState(0);
  // True only while the results on screen are the previous session's last
  // scan, auto-restored on load — never after a scan the customer actually
  // ran just now. Without this flag a plain page refresh silently repopulates
  // the table with old data and nothing on screen explains why.
  const [restoredFromLastScan, setRestoredFromLastScan] = useState(false);
  const [sortField, setSortField] = useState('volumeRatio');
  const [sortDir, setSortDir] = useState('desc');
  const [minRatio, setMinRatio] = useState('1.5');
  const [minCap, setMinCap] = useState('1');
  const [search] = useState('');
  const [sectorFilter] = useState('All');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [resultsOwner, setResultsOwner] = useState(storageScope);
  if (resultsOwner !== storageScope) {
    setResultsOwner(storageScope);
    setResults(null);
    setScanTime(null);
    setScanDataStatus(null);
    setScanDataAsOf(null);
    setMarketClosed(false);
    setFromCache(false);
    setCacheAge(0);
    setRestoredFromLastScan(false);
  }

  /* ── Chart modal state ── */
  const [chartOpen, setChartOpen] = useState(false);
  const [chartSymbol, setChartSym] = useState('');
  const [chartName, setChartName] = useState('');

  function openChart(symbol, name) {
    setChartSym(symbol);
    setChartName(name || symbol);
    setChartOpen(true);
  }

  function closeChart() {
    setChartOpen(false);
  }

  /* ── SSE — real-time background scan updates ── */
  const [liveAlert, setLiveAlert] = useState(null);
  const [radarEvent, setRadarEvent] = useState(null);

  /* ── Notification state ── */
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [showAlertPanel, setShowAlertPanel] = useState(false);
  const [alertHistory, setAlertHistory] = useState(function () {
    try {
      return JSON.parse(localStorage.getItem(scopedStorageKey('vs-alert-history'))) || [];
    } catch (e) {
      return [];
    }
  });
  const [unreadCount, setUnreadCount] = useState(function () {
    try {
      return parseInt(localStorage.getItem(scopedStorageKey('vs-alert-unread')) || '0', 10);
    } catch (e) {
      return 0;
    }
  });
  const prevResults = useRef(null);
  const notifPoll = useRef(null);

  function addAlertToHistory(sym, title, body) {
    var entry = { id: Date.now() + Math.random(), sym: sym, title: title, body: body, time: new Date().toISOString() };
    setAlertHistory(function (prev) {
      var next = [entry].concat(prev).slice(0, 100);
      localStorage.setItem(scopedStorageKey('vs-alert-history'), JSON.stringify(next));
      return next;
    });
    setUnreadCount(function (c) {
      var next = c + 1;
      localStorage.setItem(scopedStorageKey('vs-alert-unread'), String(next));
      return next;
    });
  }

  function removeAlertFromHistory(id) {
    setAlertHistory(function (prev) {
      var next = prev.filter(function (a) {
        return a.id !== id;
      });
      localStorage.setItem(scopedStorageKey('vs-alert-history'), JSON.stringify(next));
      return next;
    });
    if (typeof id === 'string' && id.indexOf('srv-') === 0) {
      fetch('/api/notifications/' + id.slice(4), {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + getToken() },
      }).catch(function () {});
    }
  }

  function clearAllAlerts() {
    setAlertHistory([]);
    localStorage.removeItem(scopedStorageKey('vs-alert-history'));
    if (user) {
      fetch('/api/notifications', { method: 'DELETE', headers: { Authorization: 'Bearer ' + getToken() } }).catch(
        function () {}
      );
    }
  }

  // Catches alerts the user missed while the app was closed (computer off,
  // push dismissed before being read, etc) — the server persists every alert
  // it sends (see checkWatchlistAlerts/runDigestTick), this pulls that
  // history in on load and whenever the tab becomes visible again.
  const refreshServerNotifications = useCallback(() => {
    if (!user) return;
    fetch('/api/notifications', { headers: { Authorization: 'Bearer ' + getToken() } })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (d) {
        if (!d || !d.notifications) return;
        var serverEntries = d.notifications.map(function (n) {
          return {
            id: 'srv-' + n.id,
            sym: n.symbol || '',
            scanType: n.scan_type || null,
            title: n.title,
            body: n.body,
            time: new Date(n.created_at * 1000).toISOString(),
          };
        });
        setAlertHistory(function (prev) {
          var localOnly = prev.filter(function (a) {
            return typeof a.id !== 'string' || a.id.indexOf('srv-') !== 0;
          });
          // Drop server entries that duplicate something already added live
          // via SSE/local polling during this same session.
          var localKeys = new Set(
            localOnly.map(function (a) {
              return a.title + '|' + a.body;
            })
          );
          var freshServer = serverEntries.filter(function (a) {
            return !localKeys.has(a.title + '|' + a.body);
          });
          var merged = freshServer
            .concat(localOnly)
            .sort(function (a, b) {
              return new Date(b.time) - new Date(a.time);
            })
            .slice(0, 100);
          localStorage.setItem(scopedStorageKey('vs-alert-history'), JSON.stringify(merged));
          return merged;
        });
        setUnreadCount(function (c) {
          var next = Math.max(c, d.unreadCount || 0);
          localStorage.setItem(scopedStorageKey('vs-alert-unread'), String(next));
          return next;
        });
      })
      .catch(function () {});
  }, [getToken, scopedStorageKey, setUnreadCount, user]);

  useEffect(
    function () {
      if (!user) return;
      refreshServerNotifications();
      function onVisible() {
        if (document.visibilityState === 'visible') refreshServerNotifications();
      }
      document.addEventListener('visibilitychange', onVisible);
      return function () {
        document.removeEventListener('visibilitychange', onVisible);
      };
    },
    [refreshServerNotifications, user]
  );

  // SSE and Web Push are the fast paths, but neither should be the only way
  // an active browser learns about an alert. Poll the durable notification
  // history while the tab is visible so a reconnect, sleeping mobile browser,
  // or blocked push permission cannot make a delivered alert appear lost.
  useEffect(
    function () {
      if (!user) return;
      const timer = window.setInterval(function () {
        if (document.visibilityState === 'visible') refreshServerNotifications();
      }, 30_000);
      return function () {
        window.clearInterval(timer);
      };
    },
    [refreshServerNotifications, user]
  );

  /* New filter state */
  const [minChange] = useState('');
  const [maxChange] = useState('');
  const [exchangeFilter] = useState('All');
  const [minVol, setMinVol] = useState('');

  /* ── Subscription tier — authoritative source is user.tier from the DB.
        Never read from localStorage; the server enforces this independently. ── */
  var isPremium = !!(user && user.is_premium);
  var userTier = user ? user.tier || 'free' : 'free';
  var isElite = userTier === 'elite';

  /* ── Shared scan quota (unlimited for 7 days on free tier, then blocked
        until upgrade; 5/24h on premium; unlimited on elite) ── */
  const { scanMeta, setScanMeta, refreshQuota } = useScanQuota();
  // Re-sync whenever the user switches tabs too, not just on first mount —
  // otherwise the topbar counter can go stale after spending a scan on a
  // different page (e.g. MA Scanner) without a full reload.
  useEffect(
    function () {
      refreshQuota();
    },
    [refreshQuota, page]
  );

  // The 7-day free trial grants the COMPLETE Elite feature set — push,
  // watchlist alerts, AND daily scheduled scans — to every account, free.
  // `user.elite_access` is the server's authoritative answer (Elite OR still
  // in-trial), available immediately from /me; the scanMeta fallback covers a
  // cached /me response that predates that field. `canNotify` is kept as an
  // alias since it's threaded through many call sites already.
  var eliteAccess = hasEliteAccess(user, scanMeta);
  var premiumFeatureAccess = hasPremiumFeatureAccess(user, scanMeta);
  var canNotify = eliteAccess;

  // Entitlement must be derived BEFORE it is used as an effect dependency.
  // Previously the hoisted `var eliteAccess` was always undefined at the
  // earlier hook call, so logging in never restarted ticket acquisition.
  const { ticket: sseTicket, renewTicket } = useStreamTicket({
    enabled: eliteAccess,
    userId: user?.id,
    getToken,
    refreshSession,
  });
  useSSE(
    sseTicket ? '/api/stream?ticket=' + encodeURIComponent(sseTicket) : null,
    {
      connected: () => {},
      ping: () => {},
      'auth-error': renewTicket,
      'scan-update': (d) => {
        if (!Array.isArray(d.results)) return;
        // Never replace a custom/in-progress scan with the background default.
        const canHydrateDefaultScanner =
          page === 'scanner' &&
          !scanning &&
          results === null &&
          scanMode === null &&
          minRatio === '1.5' &&
          minCap === '1' &&
          !minPrice &&
          !maxPrice &&
          !minVol;
        if (canHydrateDefaultScanner) {
          setResults(d.results);
          setScanTime(d.scanTime || null);
          setScanDataStatus(d.dataStatus || null);
          setScanDataAsOf(d.dataAsOf || null);
          setFromCache(true);
          setCacheAge(0);
          setRestoredFromLastScan(false);
        }
      },
      alert: (d) => {
        addAlertToHistory(d.symbol, d.title, d.body);
        setLiveAlert(d);
        setTimeout(() => setLiveAlert(null), 6000);
        clearAlertLevelLocal(d.symbol);
      },
      'radar-event': (d) => {
        addAlertToHistory(d.symbol, d.title, d.body);
        setRadarEvent(d);
        setLiveAlert(d);
        setTimeout(() => setLiveAlert(null), 6000);
      },
    },
    eliteAccess
  );

  // A plan prompt belongs to an explicit attempt to use a paid feature,
  // never to opening a page (especially privacy/accessibility documents).
  const [showTrialEndedModal, setShowTrialEndedModal] = useState(false);
  function onTrialEnded() {
    setShowTrialEndedModal(true);
  }

  /* ── Scan Presets ── */
  const [presets, setPresets] = useState(function () {
    try {
      return JSON.parse(localStorage.getItem(scopedStorageKey('vs-presets'))) || [];
    } catch (e) {
      return [];
    }
  });
  const [presetName, setPresetName] = useState('');
  const [showPresetPanel, setShowPresetPanel] = useState(false);

  function savePreset() {
    if (!presetName.trim()) return;
    var preset = {
      name: presetName.trim(),
      minRatio: minRatio,
      minCap: minCap,
      minPrice: minPrice,
      maxPrice: maxPrice,
      minVol: minVol,
    };
    var updated = [].concat(presets, [preset]);
    setPresets(updated);
    localStorage.setItem(scopedStorageKey('vs-presets'), JSON.stringify(updated));
    setPresetName('');
    setShowPresetPanel(false);
  }

  function loadPreset(p) {
    setMinRatio(p.minRatio || '1.5');
    setMinCap(p.minCap || '1');
    setMinPrice(p.minPrice || '');
    setMaxPrice(p.maxPrice || '');
    setMinVol(p.minVol || '');
  }

  function deletePreset(idx) {
    var updated = presets.filter(function (_, i) {
      return i !== idx;
    });
    setPresets(updated);
    localStorage.setItem(scopedStorageKey('vs-presets'), JSON.stringify(updated));
  }

  /* ── Relative Volume Alert Levels — backed by the server so thresholds
     survive closing the tab and feed the push-notification pipeline.
     localStorage is kept only as an instant-paint cache. ── */
  const [alertLevels, setAlertLevels] = useState(function () {
    try {
      return JSON.parse(localStorage.getItem(scopedStorageKey('vs-alert-levels'))) || {};
    } catch (e) {
      return {};
    }
  });
  const alertFired = useRef({});

  useEffect(
    function () {
      if (!canNotify) return;
      fetch('/api/watchlist-alerts', { headers: { Authorization: 'Bearer ' + getToken() } })
        .then(function (r) {
          return r.ok ? r.json() : {};
        })
        .then(function (d) {
          setAlertLevels(d || {});
          localStorage.setItem(scopedStorageKey('vs-alert-levels'), JSON.stringify(d || {}));
        })
        .catch(function () {});
    },
    [canNotify, getToken, scopedStorageKey]
  );

  // alertData is either { type: 'volume', minRatio } or
  // { type: 'price', targetPrice, referencePrice }. The client reference price
  // is only a compatibility field for older callers; the server re-verifies
  // the current price and returns the authoritative starting side.
  async function setAlertLevel(symbol, alertData) {
    if (!canNotify) return false;
    try {
      const response = await fetch('/api/watchlist-alerts/' + symbol, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
        body: JSON.stringify(alertData),
      });
      const data = await response.json().catch(function () {
        return {};
      });
      if (!response.ok) throw new Error(data.error || 'לא הצלחנו לשמור את ההתראה');

      // Store only the server-confirmed representation. In particular, never
      // let the local polling path use a client-side startingSide that was
      // computed from a stale quote after the server chose a different side.
      let savedAlert;
      if (
        data.type === 'price' &&
        Number.isFinite(Number(data.targetPrice)) &&
        Number(data.targetPrice) > 0 &&
        (data.startingSide === 'above' || data.startingSide === 'below')
      ) {
        savedAlert = { type: 'price', targetPrice: Number(data.targetPrice), startingSide: data.startingSide };
      } else if (data.type === 'volume' && Number.isFinite(Number(data.minRatio)) && Number(data.minRatio) > 0) {
        savedAlert = { type: 'volume', minRatio: Number(data.minRatio) };
      } else {
        throw new Error('לא הצלחנו לאמת את ההתראה. אפשר לנסות שוב.');
      }
      setAlertLevels(function (prev) {
        const updated = Object.assign({}, prev, { [symbol]: savedAlert });
        localStorage.setItem(scopedStorageKey('vs-alert-levels'), JSON.stringify(updated));
        return updated;
      });
      return true;
    } catch (error) {
      showToast('לא הצלחנו לשמור את ההתראה. אפשר לנסות שוב.');
      return false;
    }
  }

  async function removeAlertLevel(symbol) {
    if (!canNotify) return false;
    try {
      const response = await fetch('/api/watchlist-alerts/' + symbol, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + getToken() },
      });
      const data = await response.json().catch(function () {
        return {};
      });
      if (!response.ok) throw new Error(data.error || 'לא הצלחנו להסיר את ההתראה');
      clearAlertLevelLocal(symbol);
      return true;
    } catch (error) {
      showToast('לא הצלחנו להסיר את ההתראה. אפשר לנסות שוב.');
      return false;
    }
  }

  // Local-only counterpart to removeAlertLevel — used when the server has
  // already cancelled the threshold itself (a fired one-shot alert), so
  // there's nothing to DELETE remotely, just local state to catch up.
  function clearAlertLevelLocal(symbol) {
    setAlertLevels(function (prev) {
      if (!(symbol in prev)) return prev;
      var updated = Object.assign({}, prev);
      delete updated[symbol];
      localStorage.setItem(scopedStorageKey('vs-alert-levels'), JSON.stringify(updated));
      return updated;
    });
    delete alertFired.current[symbol];
  }

  const [alertModalSymbol, setAlertModalSymbol] = useState(null);
  const [alertModalPrice, setAlertModalPrice] = useState(0);

  function promptCreateAlert(symbol, price) {
    if (!canNotify) {
      openUpgradeModal();
      return;
    }
    setAlertModalSymbol(symbol);
    setAlertModalPrice(price || 0);
  }

  /* ── Push Notifications — real device push that fires even with the app
     closed. Delivery is driven server-side (server/services/webPush.js)
     against the same thresholds set above. Subscribing is opened up during
     the free trial (canNotify). ── */
  var {
    pushSupported,
    notificationApiSupported,
    notificationPermission,
    pushEnabled,
    pushBusy,
    pushError,
    checkSubscribed,
    enablePush,
    disablePush,
  } = usePushSubscription();

  useEffect(
    function () {
      if (!canNotify || !pushSupported) return;
      checkSubscribed();
    },
    [canNotify, checkSubscribed, pushSupported]
  );

  /* ── Watchlist — backed by the server so starred tickers follow the
     account across devices, not just the browser that starred them.
     localStorage is kept only as an instant-paint cache (same pattern as
     alertLevels above). ── */
  const {
    watchlist,
    watchlistData,
    watchlistDataAsOf,
    watchlistQuoteStatus,
    watchlistLoading,
    watchlistError,
    setWatchlistError,
    refreshWatchlist,
    toggleWatchlistTicker,
    isInWatchlist,
  } = useWatchlist({ user, getToken, storageKey: scopedStorageKey('vs-watchlist') });

  /* ── Upgrade modal ── */
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeContext, setUpgradeContext] = useState('general');

  const openUpgradeModal = useCallback(
    function (context) {
      setUpgradeContext(context === 'trial-ended' ? 'trial-ended' : 'general');
      setShowUpgradeModal(true);
    },
    [setShowUpgradeModal, setUpgradeContext]
  );

  useEffect(
    function () {
      if (showUpgradeModal) track('upgrade_modal_shown', { tier: userTier, page: page });
    },
    [page, showUpgradeModal, userTier]
  );

  /* Toast state */
  const [toastMsg, setToastMsg] = useState('');
  const [toastShow, setToastShow] = useState(false);
  const toastTimeout = useRef(null);

  function showToast(msg) {
    setToastMsg(msg);
    setToastShow(true);
    if (toastTimeout.current) clearTimeout(toastTimeout.current);
    toastTimeout.current = setTimeout(function () {
      setToastShow(false);
    }, 5000);
  }

  // Welcome toast after Google OAuth callback
  const prevUserRef = useRef(null);
  useEffect(
    function () {
      if (user && !prevUserRef.current) {
        var wasGoogleAuth = sessionStorage.getItem('google_auth_pending');
        if (wasGoogleAuth) {
          sessionStorage.removeItem('google_auth_pending');
          showToast('התחברת בתור ' + user.email);
        }
      }
      prevUserRef.current = user;
    },
    [user]
  );

  // Show toast if Google OAuth failed, or if this session was signed out
  // because the account logged in on another device (one active device at
  // a time, enforced server-side).
  useEffect(
    function () {
      if (authError === 'session_replaced') {
        showToast('החשבון שלך התחבר במכשיר אחר. יש להתחבר שוב.');
        clearAuthError();
      } else if (authError) {
        showToast('ההתחברות עם Google לא הצליחה. אפשר לנסות שוב.');
        clearAuthError();
      }
    },
    [authError, clearAuthError]
  );

  // Whop's checkout returns here after EVERY checkout attempt — success or
  // cancelled/failed alike — appending its own
  // ?status=success|error (see server/routes/checkout.js's redirectUrl,
  // which deliberately doesn't bake in an assumed outcome). Only a real
  // "success" status shows anything; anything else is treated as "nothing
  // happened," matching reality. The tier upgrade itself lands via the
  // server-side webhook, which can trail this redirect by a moment, so
  // refresh a couple of times rather than trusting the first fetch.
  //
  // Which tier was actually bought isn't in this URL at all — UpgradeModal
  // stashes it in localStorage right before redirecting to Whop so the
  // welcome screen can show the right badge/copy immediately, rather than
  // sitting blank until the webhook confirms.
  //
  // handledStatusRef guards against React StrictMode's dev-only
  // mount→cleanup→mount replay of this effect: without it, the first pass
  // reads and clears vs_pending_tier, then the second pass finds it already
  // gone and falls through to the "just a toast" branch — showing BOTH the
  // welcome modal AND the generic toast for the same purchase. The ref
  // survives that replay (only a full unmount would reset it), so it makes
  // the localStorage read-and-clear effectively run exactly once.
  const [welcomeTier, setWelcomeTier] = useState(null);
  const handledStatusRef = useRef(false);
  // Always mirrors the latest `user` value so the post-checkout polling loop
  // can detect when the webhook has landed without a stale closure.
  const userRef = useRef(user);
  useEffect(
    function () {
      userRef.current = user;
    },
    [user]
  );
  useEffect(
    function () {
      var status = new URLSearchParams(location.search).get('status');
      if (!status) {
        // Reset only after the success/error query has been consumed. This
        // keeps React StrictMode's replay idempotent while still allowing a
        // second purchase (for example, Premium followed by Elite upgrade)
        // during the same mounted App instance.
        handledStatusRef.current = false;
        return;
      }
      var cleanedSearch = new URLSearchParams(location.search);
      cleanedSearch.delete('status');
      var cleanedSearchString = cleanedSearch.toString();
      var cleanUrl = location.pathname + (cleanedSearchString ? '?' + cleanedSearchString : '') + (location.hash || '');
      restoreWhopReturnScroll();
      navigate(cleanUrl, { replace: true });
      if (status !== 'success') {
        // A cancelled/failed checkout must not leave a stale tier handoff in
        // this browser. Otherwise a later, unrelated success callback could
        // open the wrong welcome screen.
        localStorage.removeItem('vs_pending_tier');
        showToast('התשלום לא הושלם. אפשר לנסות שוב.');
        return;
      }
      if (handledStatusRef.current) return;
      handledStatusRef.current = true;
      var pendingTier = localStorage.getItem('vs_pending_tier');
      localStorage.removeItem('vs_pending_tier');
      if (pendingTier === 'premium' || pendingTier === 'elite') {
        queueMicrotask(() => setWelcomeTier(pendingTier));
      } else {
        // A success callback without a local tier handoff can happen when a
        // checkout was completed in another tab. Refresh once, but do not
        // start a long tier-specific polling loop when there is no tier to
        // verify.
        showToast('התשלום התקבל. מעדכנים את הגישה שלך…');
        refreshUser().catch(() => {});
        return;
      }
    },
    [location.pathname, location.search, location.hash, navigate, refreshUser]
  );

  // Poll independently from the callback URL cleanup above. Navigating from
  // ?status=success back to the clean route reruns the URL effect; keeping
  // this loop in its own effect prevents that harmless navigation from
  // cancelling the only refresh that can observe the webhook's tier update.
  useEffect(
    function () {
      if (!welcomeTier) return undefined;
      var cancelled = false;
      var delays = [1000, 3000, 8000, 20000, 45000];
      (async function poll() {
        for (var i = 0; i < delays.length; i++) {
          await new Promise(function (resolve) {
            setTimeout(resolve, delays[i]);
          });
          if (cancelled) return;
          await refreshUser().catch(function () {});
          if (cancelled) return;
          var currentUser = userRef.current;
          if (currentUser && currentUser.tier === welcomeTier) return;
        }
      })();
      return function () {
        cancelled = true;
      };
    },
    [welcomeTier, refreshUser]
  );

  // Tapping a scheduled-scan push notification (or clicking one in the bell
  // panel) lands here as ?notif=<id> — fetch that exact notification's own
  // scan results and show them in a dedicated modal, instead of silently
  // dropping the user on whatever the current page happens to show. Query
  // param is consumed only after authentication and a successful detail load.
  const [scheduledScanNotif, setScheduledScanNotif] = useState(null);
  const receiveScheduledNotification = useCallback(
    (notification) => setScheduledScanNotif({ ownerId: user?.id, notification }),
    [user?.id]
  );
  const openScheduledNotification = useCallback(
    (rawId) => {
      // Local-only alert entries (a Date.now()+Math.random() id) never made it
      // to the server, so there's nothing to fetch — only 'srv-<id>' entries
      // (persisted via addNotification) can possibly have scan results.
      if (typeof rawId !== 'string' || !/^srv-[1-9]\d{0,14}$/.test(rawId) || !user?.id) return;
      // Bell clicks use the same owner-scoped, abortable recovery path as a
      // push deep link, rather than a second fetch that could outlive logout.
      var params = new URLSearchParams(location.search);
      params.set('notif', rawId);
      navigate(location.pathname + '?' + params.toString() + (location.hash || ''));
    },
    [user?.id, location.search, location.pathname, location.hash, navigate]
  );
  useNotificationDeepLink({
    userId: user?.id,
    isLoading,
    authLoadError,
    getToken,
    refreshSession,
    onNotification: receiveScheduledNotification,
  });

  // Open AuthModal automatically when Google OAuth returns (show consent screen)
  useEffect(
    function () {
      if (pendingGoogleToken) {
        queueMicrotask(() => setShowAuthModal(true));
      }
    },
    [pendingGoogleToken]
  );

  /* ── Notification helpers ── */
  function playBeep() {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {}
  }

  function isMarketHours() {
    var now = new Date();
    var etStr = now.toLocaleString('en-US', { timeZone: 'America/New_York' });
    var et = new Date(etStr);
    var day = et.getDay();
    if (day === 0 || day === 6) return false;
    var mins = et.getHours() * 60 + et.getMinutes();
    return mins >= 570 && mins < 960;
  }

  useEffect(
    function () {
      if (!notificationsEnabled) {
        if (notifPoll.current) clearInterval(notifPoll.current);
        return;
      }

      function checkForNewTickers() {
        if (!isMarketHours()) return;
        fetch('/api/last-results', { headers: { Authorization: 'Bearer ' + getToken() } })
          .then(function (r) {
            return r.json();
          })
          .then(function (d) {
            if (!d.results || !d.results.length) return;
            var currentTickers = d.results.map(function (r) {
              return r.symbol;
            });
            var prev = prevResults.current;
            if (prev !== null) {
              var newTickers = currentTickers.filter(function (sym) {
                return prev.indexOf(sym) === -1;
              });
              if (newTickers.length > 0) {
                newTickers.forEach(function (sym) {
                  var stock = d.results.find(function (r) {
                    return r.symbol === sym;
                  });
                  if (!stock || stock.previousMatch || stock.quoteDataStatus === 'stale') return;
                  var notification = marketSignalNotificationFor([stock]);
                  var title = notification.title;
                  var body = notification.body;
                  addAlertToHistory(sym, title, body);
                  if (window.Notification && Notification.permission === 'granted') {
                    new Notification(title, { body: body, icon: '/icon-192.png', tag: sym });
                  }
                  playBeep();
                });
              }
            }
            prevResults.current = currentTickers;

            var levels = {};
            try {
              levels = JSON.parse(localStorage.getItem(scopedStorageKey('vs-alert-levels'))) || {};
            } catch (e) {}
            d.results.forEach(function (stock) {
              if (stock.previousMatch || stock.quoteDataStatus === 'stale') return;
              var alertData = levels[stock.symbol];
              if (!alertData || alertFired.current[stock.symbol]) return;

              var title, body;
              var livePrice = Number(stock.price);
              if (!Number.isFinite(livePrice) || livePrice <= 0) return;
              if (alertData.type === 'price') {
                var side = livePrice >= alertData.targetPrice ? 'above' : 'below';
                if (side === alertData.startingSide) return;
                var notification = marketSignalNotificationFor([stock]);
                title = notification.title;
                body = notification.body;
              } else {
                var liveRatio = Number(stock.volumeRatio);
                if (!Number.isFinite(liveRatio) || liveRatio <= 0 || liveRatio < alertData.minRatio) return;
                var volumeNotification = marketSignalNotificationFor([stock]);
                title = volumeNotification.title;
                body = volumeNotification.body;
              }

              alertFired.current[stock.symbol] = true;
              addAlertToHistory(stock.symbol, title, body);
              if (window.Notification && Notification.permission === 'granted') {
                new Notification(title, { body: body, icon: '/icon-192.png', tag: 'alert-' + stock.symbol });
              }
              playBeep();
              // One-shot: cancel the threshold itself once it fires, same
              // as the server-side alert — no re-arming if the condition
              // becomes true again, the user has to set a new alert for that.
              removeAlertLevel(stock.symbol);
            });
          })
          .catch(function () {});
      }

      checkForNewTickers();
      notifPoll.current = setInterval(checkForNewTickers, 60000);

      return function () {
        if (notifPoll.current) clearInterval(notifPoll.current);
      };
    },
    // These handlers are intentionally render-local and the App is remounted
    // on account changes; the effect only needs to restart when polling is
    // enabled or disabled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notificationsEnabled]
  );

  // The bell's "Notifications on" label is a promise to the customer that
  // this browser will actually show them — it must only ever go true once
  // Notification.permission is actually 'granted'. The bug this replaces
  // set it true whenever permission wasn't exactly 'default' (i.e. also for
  // 'denied', and for browsers with no Notification API at all), so a
  // customer who had blocked notifications — or whose browser doesn't
  // support them — still saw "on" with zero chance any notification would
  // ever fire.
  function requestNotificationPermissionIfNeeded() {
    if (!window.Notification) return; // unsupported — stays off, never claims otherwise
    if (Notification.permission === 'granted') {
      setNotificationsEnabled(true);
    } else if (Notification.permission === 'default') {
      Notification.requestPermission().then(function (perm) {
        if (perm === 'granted') setNotificationsEnabled(true);
      });
    }
    // 'denied': stays off — the browser will silently refuse anyway.
  }

  function handleBellClick() {
    var opening = !showAlertPanel;
    setShowAlertPanel(opening);
    if (opening) {
      setUnreadCount(0);
      localStorage.setItem(scopedStorageKey('vs-alert-unread'), '0');
      if (user) {
        fetch('/api/notifications/read', { method: 'POST', headers: { Authorization: 'Bearer ' + getToken() } }).catch(
          function () {}
        );
      }
      if (!notificationsEnabled) requestNotificationPermissionIfNeeded();
    }
  }

  function toggleNotifications() {
    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      prevResults.current = null;
    } else {
      requestNotificationPermissionIfNeeded();
    }
  }

  function startScan() {
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    if (!isPremium && categoryQuota(scanMeta, 'capitalFlow').exhausted) {
      setShowTrialEndedModal(true);
      return;
    }
    var cap = parseFloat(minCap) * 1e9;
    // The interactive UI uses the origin's async scan contract so a
    // reverse-proxy timeout cannot leave the table in an ambiguous state.
    // The optional edge cache remains available for legacy synchronous API
    // callers, but must not cache a user-specific queued scan id.
    var scanUrl = '/api/scan?async=1&minVolumeRatio=' + minRatio + '&minMarketCap=' + cap;
    if (minPrice) scanUrl += '&minPrice=' + minPrice;
    if (maxPrice) scanUrl += '&maxPrice=' + maxPrice;
    if (minVol) scanUrl += '&minVol=' + encodeURIComponent(minVol);
    if (scanMode === 'sectors' && selectedSectors.length > 0) {
      scanUrl += '&sectors=' + encodeURIComponent(selectedSectors.join(','));
    } else if (scanMode === 'nasdaq100') {
      scanUrl += '&list=nasdaq100';
    } else if (scanMode === 'sp500') {
      scanUrl += '&list=sp500';
    }
    void start(scanUrl);
  }

  const handleSort = function (f) {
    setSortDir(sortField === f ? (sortDir === 'asc' ? 'desc' : 'asc') : 'desc');
    setSortField(f);
  };

  const handleSortDoubleClick = function () {
    setSortField('volumeRatio');
    setSortDir('desc');
  };

  const filtered = results
    ? results.filter(function (r) {
        if (search) {
          var q = search.toLowerCase();
          if (!r.symbol.toLowerCase().includes(q) && !(r.name || '').toLowerCase().includes(q)) return false;
        }
        if (sectorFilter !== 'All' && r.sector !== sectorFilter) return false;
        if (minPrice && r.price < parseFloat(minPrice)) return false;
        if (maxPrice && r.price > parseFloat(maxPrice)) return false;
        /* New filters */
        if (minChange && r.change < parseFloat(minChange)) return false;
        if (maxChange && r.change > parseFloat(maxChange)) return false;
        if (exchangeFilter !== 'All' && r.exchange !== exchangeFilter) return false;
        if (minVol) {
          var minVolNum = parseVolInput(minVol);
          if (minVolNum > 0 && r.volume < minVolNum) return false;
        }
        return true;
      })
    : [];

  const sorted = [].concat(filtered).sort(function (a, b) {
    var av = a[sortField],
      bv = b[sortField];
    if (typeof av === 'string') return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    return sortDir === 'asc' ? av - bv : bv - av;
  });

  // The public marketing page shown to logged-out visitors at "/" stays
  // separate from the signed-in application shell.
  var isGuestLanding = location.pathname === '/' && !user;

  return (
    <>
      <Toast message={toastMsg} show={toastShow} onClose={() => setToastShow(false)} />

      <PilotGate user={user} onAccept={acceptPilotTerms} onSignOut={logout} />

      {showAuthModal && (
        <Suspense fallback={null}>
          <AuthModal initialScreen={authInitialScreen} onClose={() => setShowAuthModal(false)} />
        </Suspense>
      )}

      <PushPermissionPrompt
        user={user}
        canNotify={eliteAccess}
        pushSupported={pushSupported}
        pushBusy={pushBusy}
        pushError={pushError}
        enablePush={enablePush}
      />
      <InstallPrompt />

      <Suspense fallback={null}>
        {showUpgradeModal && (
          <UpgradeModal
            userTier={userTier}
            trialEnded={upgradeContext === 'trial-ended'}
            onClose={() => setShowUpgradeModal(false)}
          />
        )}
        {showTrialEndedModal && (
          <TrialEndedModal
            onClose={() => setShowTrialEndedModal(false)}
            onUpgrade={() => {
              setShowTrialEndedModal(false);
              openUpgradeModal('trial-ended');
            }}
          />
        )}

        {alertModalSymbol && (
          <AlertThresholdModal
            symbol={alertModalSymbol}
            current={alertLevels[alertModalSymbol]}
            currentPrice={alertModalPrice}
            onClose={() => setAlertModalSymbol(null)}
            onSave={async (alertData) => {
              const saved = await setAlertLevel(alertModalSymbol, alertData);
              if (saved) setAlertModalSymbol(null);
              return saved;
            }}
            onRemove={async () => {
              const removed = await removeAlertLevel(alertModalSymbol);
              if (removed) setAlertModalSymbol(null);
            }}
            pushSupported={pushSupported}
            pushEnabled={pushEnabled}
            pushBusy={pushBusy}
            pushError={pushError}
            onEnablePush={enablePush}
          />
        )}
      </Suspense>

      {welcomeTier && (
        <Suspense fallback={null}>
          <WelcomeTierModal
            tier={welcomeTier}
            confirmed={userTier === welcomeTier}
            onClose={() => setWelcomeTier(null)}
          />
        </Suspense>
      )}

      {scheduledScanNotif && scheduledScanNotif.ownerId === user?.id && (
        <Suspense fallback={null}>
          <ScheduledScanResultsModal
            notification={scheduledScanNotif.notification}
            onClose={() => setScheduledScanNotif(null)}
            isInWatchlist={isInWatchlist}
            toggleWatchlistTicker={toggleWatchlistTicker}
          />
        </Suspense>
      )}

      {isGuestLanding ? (
        <Suspense fallback={<div className="page-loading">טוענים…</div>}>
          <LandingPage onGetStarted={landingGetStarted} />
        </Suspense>
      ) : (
        <div className="app">
          <Topbar
            user={user}
            isElite={isElite}
            isPremium={isPremium}
            isTrial={eliteAccess && !isElite}
            logout={logout}
            page={page}
            results={results}
            scanning={scanning}
            scanMeta={scanMeta}
            onUpgrade={() => openUpgradeModal()}
            onSignIn={() => setShowAuthModal(true)}
            notificationsEnabled={notificationsEnabled}
            showAlertPanel={showAlertPanel}
            onBellClick={handleBellClick}
            unreadCount={unreadCount}
            alertHistory={alertHistory}
            onClearAll={clearAllAlerts}
            onClosePanel={() => setShowAlertPanel(false)}
            onRemoveAlert={removeAlertFromHistory}
            onOpenNotification={openScheduledNotification}
            onToggleNotifications={toggleNotifications}
            getToken={getToken}
            onPasswordChanged={(token, userData) => login(token, userData)}
            onAccountDeleted={logout}
            onOpenScheduling={openSchedulingFromProfile}
            canNotify={canNotify}
            pushSupported={pushSupported}
            notificationApiSupported={notificationApiSupported}
            notificationPermission={notificationPermission}
            pushEnabled={pushEnabled}
            pushBusy={pushBusy}
            pushError={pushError}
            onEnablePush={enablePush}
            onDisablePush={disablePush}
            setPage={setPage}
          />

          <Routes>
            <Route path="/" element={<Navigate to="/scanner" replace />} />

            <Route
              path="/ma"
              element={
                <Suspense fallback={<div className="page-loading">טוענים…</div>}>
                  <MAScannerPage
                    onSignIn={() => openAuthModal('login')}
                    onCreateAccount={() => openAuthModal('signup')}
                    onUpgrade={() => openUpgradeModal()}
                    onTrialEnded={onTrialEnded}
                    isInWatchlist={isInWatchlist}
                    toggleWatchlistTicker={toggleWatchlistTicker}
                    alertLevels={alertLevels}
                    promptCreateAlert={promptCreateAlert}
                    pushSupported={pushSupported}
                    pushEnabled={pushEnabled}
                    pushBusy={pushBusy}
                    pushError={pushError}
                    onEnablePush={enablePush}
                  />
                </Suspense>
              }
            />

            <Route
              path="/flow"
              element={
                <Suspense fallback={<div className="page-loading">טוענים…</div>}>
                  <MoneyFlow
                    setShowUpgradeModal={setShowUpgradeModal}
                    onSignIn={() => openAuthModal('login')}
                    onCreateAccount={() => openAuthModal('signup')}
                    onTrialEnded={onTrialEnded}
                    alertLevels={alertLevels}
                    promptCreateAlert={promptCreateAlert}
                    pushSupported={pushSupported}
                    pushEnabled={pushEnabled}
                    pushBusy={pushBusy}
                    pushError={pushError}
                    onEnablePush={enablePush}
                  />
                </Suspense>
              }
            />

            <Route
              path="/fundamentals"
              element={
                <Suspense fallback={<div className="page-loading">טוענים…</div>}>
                  <FundamentalsPage
                    onUpgrade={() => openUpgradeModal()}
                    onSignIn={() => openAuthModal('login')}
                    onCreateAccount={() => openAuthModal('signup')}
                  />
                </Suspense>
              }
            />

            <Route
              path="/watchlist"
              element={
                <Suspense fallback={<div className="page-loading">טוענים…</div>}>
                  <WatchlistPage
                    watchlist={watchlist}
                    watchlistData={watchlistData}
                    watchlistDataAsOf={watchlistDataAsOf}
                    watchlistQuoteStatus={watchlistQuoteStatus}
                    watchlistLoading={watchlistLoading}
                    watchlistError={watchlistError}
                    refreshWatchlist={refreshWatchlist}
                    toggleWatchlistTicker={toggleWatchlistTicker}
                    setWatchlistError={setWatchlistError}
                    canNotify={canNotify}
                    user={user}
                    pushSupported={pushSupported}
                    pushEnabled={pushEnabled}
                    pushBusy={pushBusy}
                    pushError={pushError}
                    enablePush={enablePush}
                    disablePush={disablePush}
                    setShowUpgradeModal={setShowUpgradeModal}
                    alertLevels={alertLevels}
                    promptCreateAlert={promptCreateAlert}
                    onRequireAuth={() => openAuthModal('login')}
                    onCreateAccount={() => openAuthModal('signup')}
                  />
                </Suspense>
              }
            />

            <Route
              path="/scanner"
              element={
                <ScannerPage
                  scanning={scanning}
                  progress={progress}
                  liveResults={liveResults}
                  error={error}
                  setError={dismissError}
                  startScan={startScan}
                  isPremium={premiumFeatureAccess}
                  isElite={eliteAccess}
                  setShowUpgradeModal={setShowUpgradeModal}
                  results={results}
                  setResults={setResults}
                  setScanTime={setScanTime}
                  scanMode={scanMode}
                  setScanMode={setScanMode}
                  selectedSectors={selectedSectors}
                  setSelectedSectors={setSelectedSectors}
                  toggleSector={toggleSector}
                  minRatio={minRatio}
                  setMinRatio={setMinRatio}
                  minCap={minCap}
                  setMinCap={setMinCap}
                  minVol={minVol}
                  setMinVol={setMinVol}
                  showPresetPanel={showPresetPanel}
                  setShowPresetPanel={setShowPresetPanel}
                  presetName={presetName}
                  setPresetName={setPresetName}
                  savePreset={savePreset}
                  presets={presets}
                  loadPreset={loadPreset}
                  deletePreset={deletePreset}
                  marketClosed={marketClosed}
                  scanTime={scanTime}
                  scanDataStatus={scanDataStatus}
                  scanDataAsOf={scanDataAsOf}
                  fromCache={fromCache}
                  cacheAge={cacheAge}
                  restoredFromLastScan={restoredFromLastScan}
                  sorted={sorted}
                  sortField={sortField}
                  sortDir={sortDir}
                  handleSort={handleSort}
                  handleSortDoubleClick={handleSortDoubleClick}
                  alertLevels={alertLevels}
                  promptCreateAlert={promptCreateAlert}
                  isInWatchlist={isInWatchlist}
                  toggleWatchlistTicker={toggleWatchlistTicker}
                  scanMeta={scanMeta}
                  maxFreeSectors={MAX_FREE_SECTORS}
                  maxPremiumSectors={MAX_PREMIUM_SECTORS}
                  sectorLimit={sectorLimit}
                  user={user}
                  getToken={getToken}
                  openChart={openChart}
                  onUpgrade={() => openUpgradeModal()}
                  onSignIn={() => setShowAuthModal(true)}
                  onCreateAccount={() => openAuthModal('signup')}
                  radarEvent={radarEvent}
                  pushSupported={pushSupported}
                  pushEnabled={pushEnabled}
                  pushBusy={pushBusy}
                  pushError={pushError}
                  onEnablePush={enablePush}
                />
              }
            />

            <Route
              path="/policy"
              element={
                <Suspense fallback={<div className="page-loading">טוענים…</div>}>
                  <PolicyPage />
                </Suspense>
              }
            />

            <Route
              path="/accessibility"
              element={
                <Suspense fallback={<div className="page-loading">טוענים…</div>}>
                  <AccessibilityStatementPage />
                </Suspense>
              }
            />

            <Route
              path="*"
              element={
                <Suspense fallback={null}>
                  <NotFoundPage />
                </Suspense>
              }
            />
          </Routes>

          <footer className="site-footer">
            <div className="site-footer-col">
              <button className="site-footer-link" onClick={() => setPage('policy')}>
                תנאי שימוש ופרטיות
              </button>
              <p className="site-footer-disclaimer">
                התוכן לצורכי לימוד בלבד ואינו המלצה לפעולה. הנתונים עשויים להיות מעוכבים או לא מדויקים, ואין התחייבות
                לנכונותם.
              </p>
            </div>
          </footer>
        </div>
      )}

      {user && profileScheduleRequest?.ownerId === user.id && page === profileScheduleRequest.target && (
        <ScheduleScan
          key={profileScheduleRequest.id}
          scanType={profileScheduleRequest.scanType}
          user={user}
          initiallyOpen
          hideTrigger
          onClose={() => setProfileScheduleRequest(null)}
          onUpgrade={() => openUpgradeModal()}
          onSignIn={() => openAuthModal('login')}
          pushSupported={pushSupported}
          pushEnabled={pushEnabled}
          pushBusy={pushBusy}
          pushError={pushError}
          onEnablePush={enablePush}
        />
      )}

      {chartOpen && (
        <Suspense fallback={null}>
          <ChartModal symbol={chartSymbol} name={chartName} onClose={closeChart} />
        </Suspense>
      )}

      {liveAlert && (
        <div className="live-alert-toast" role="status" aria-live="polite">
          <span className="live-alert-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="17"
              height="17"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
          </span>
          <div className="live-alert-body">
            <span className="live-alert-kicker">LIVE ALERT</span>
            <strong>{liveAlert.title}</strong>
            <span>{liveAlert.body}</span>
          </div>
          <button
            className="live-alert-close"
            type="button"
            aria-label="סגירת ההתראה"
            onClick={() => setLiveAlert(null)}
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}

export default App;
