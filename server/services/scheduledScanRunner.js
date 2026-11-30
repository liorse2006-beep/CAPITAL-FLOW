const db = require('../db');
const { reportError } = require('../utils/reportError');
const { marketSignalNotificationFor } = require('./marketSignalNotification');
const crypto = require('node:crypto');
const { hasDeferredAccess } = require('./deferredAccess');
const { backgroundInterval, runBackgroundTask } = require('./backgroundRuntime');

// Runs `worker` over every item with at most `limit` in flight at once — a
// bounded fan-out. Used so that when hundreds of users are all scheduled for
// the same minute, their notifications go out concurrently (fast) without
// opening hundreds of simultaneous DB writes and push sends (which would
// spike load). Never rejects: a single failure is isolated to its own item.
async function mapWithConcurrency(items, limit, worker) {
  let i = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (i < items.length) {
      const idx = i++;
      try {
        await worker(items[idx]);
      } catch (err) {
        reportError(err, '[ScheduledScans] item failed');
      }
    }
  });
  await Promise.all(runners);
}

// A schedule fires when Israel local time is within this many minutes AFTER
// its scan_time (never before). Exact-minute matching used to mean that if
// the server was asleep, redeploying, or mid-scan at that one minute, the
// user's daily push silently never went out.
const FIRE_WINDOW_MIN = 3;
const SCHEDULER_POLL_MS = 15 * 1000;
const SCHEDULER_DB_RETRY_MS = 5 * 60 * 1000;
let schedulerCache = { loaded: false, scans: [] };
let schedulerCacheRefreshPromise = null;
let schedulerCacheRefreshRequested = false;
let schedulerCacheStale = false;
let schedulerCacheRetryAt = 0;
let schedulerTimer = null;
let schedulerTickPromise = null;
let lastScanAttemptMinute = null;

function israelNowMinutes(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const map = {};
  parts.forEach((p) => {
    map[p.type] = p.value;
  });
  return Number(map.hour) * 60 + Number(map.minute);
}

function israelToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const map = {};
  parts.forEach((p) => {
    map[p.type] = p.value;
  });
  return `${map.year}-${map.month}-${map.day}`;
}

function hhmmToMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return null;
  if (Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** True when `hhmm` is due: now is 0..FIRE_WINDOW_MIN minutes past it (with midnight wrap). */
function isDue(hhmm, nowMinutes, windowMinutes = FIRE_WINDOW_MIN) {
  const t = hhmmToMinutes(hhmm);
  if (t === null) return false;
  const sinceScheduled = (nowMinutes - t + 1440) % 1440;
  return sinceScheduled <= windowMinutes;
}

function schedulerMinuteKey(now = new Date()) {
  return `${israelToday(now)}:${String(israelNowMinutes(now)).padStart(4, '0')}`;
}

async function refreshScheduledScanCache(options = {}) {
  if (options.force) schedulerCacheStale = true;
  if (schedulerCacheRefreshPromise) {
    if (options.force) schedulerCacheRefreshRequested = true;
    const inFlight = schedulerCacheRefreshPromise;
    return inFlight
      .then(() => {
        if (schedulerCacheRefreshRequested) {
          schedulerCacheRefreshRequested = false;
          return refreshScheduledScanCache({ force: true });
        }
        return schedulerCache.loaded && !schedulerCacheStale;
      })
      .catch((err) => {
        schedulerCacheRefreshRequested = false;
        throw err;
      });
  }
  if (!options.force && Date.now() < schedulerCacheRetryAt) return schedulerCache.loaded && !schedulerCacheStale;

  schedulerCacheRefreshPromise = (async () => {
    try {
      await db.ready;
      const scans = await db.prepare('SELECT * FROM scheduled_scans WHERE active = 1').all();
      schedulerCache = {
        loaded: true,
        scans: Array.isArray(scans) ? scans : [],
      };
      schedulerCacheStale = false;
      schedulerCacheRetryAt = 0;
      return true;
    } catch (err) {
      schedulerCacheStale = true;
      schedulerCacheRetryAt = Date.now() + SCHEDULER_DB_RETRY_MS;
      throw err;
    }
  })();

  try {
    return await schedulerCacheRefreshPromise;
  } finally {
    schedulerCacheRefreshPromise = null;
  }
}

function dueScheduledScanRows(now = new Date()) {
  return schedulerCache.scans.filter((schedule) => isScheduledScanDue(schedule, now));
}

function isScheduledScanDue(schedule, now) {
  if (Number(schedule.active) !== 1) return false;
  const time = hhmmToMinutes(schedule.scan_time);
  if (time === null) return false;
  const today = israelToday(now);
  if (schedule.scan_date != null) {
    return schedule.scan_date < today || (schedule.scan_date === today && time <= israelNowMinutes(now));
  }
  if (time > israelNowMinutes(now)) return false;
  if (schedule.last_run_at != null) {
    const last = new Date(Number(schedule.last_run_at) * 1000);
    if (israelToday(last) === today && israelNowMinutes(last) >= time) return false;
  }
  return true;
}

async function claimScheduledScan(schedule, now) {
  if (!(await hasDeferredAccess(schedule.user_id))) return null;
  const key = `${schedule.id}:${schedule.scan_date || israelToday(now)}:${schedule.scan_time}`;
  const token = crypto.randomUUID();
  const nowSec = Math.floor(Date.now() / 1000);
  const result = await db.transaction(async (tx) => {
    await tx
      .prepare('INSERT OR IGNORE INTO scheduled_scan_runs (run_key, schedule_id, user_id) VALUES (?, ?, ?)')
      .run(key, schedule.id, schedule.user_id);
    return tx
      .prepare(
        'UPDATE scheduled_scan_runs SET claim_token = ?, lease_until = ? WHERE run_key = ? AND completed_at IS NULL AND lease_until <= ?'
      )
      .run(token, nowSec + 15 * 60, key, nowSec);
  });
  if (Number(result.changes ?? result.rowsAffected) !== 1) return null;
  return { ...schedule, runKey: key, claimToken: token };
}

let scheduledScanCycleRunning = false;

// One scan per scan_type per tick, shared by every user scheduled for that
// window — ten Elite users scheduled for 16:30 used to trigger ten separate
// full-market scans back-to-back.
async function runScanForType(scanType) {
  if (scanType === 'sectorMoving') {
    const { getSectorFlow } = require('./sectorFlow');
    const { payload } = await getSectorFlow();
    // Unavailable ETF placeholders are not actual results. Keep every
    // available sector, including partial/neutral rows, in this run's snapshot.
    return normalizeScheduledScanResult({
      ...payload,
      results: payload.results.filter((row) => row.dataStatus !== 'unavailable'),
    });
  }
  const { ALL_TICKERS } = require('../../tickers');
  if (scanType === 'maScanner') {
    const { scanMA } = require('./maScanner');
    const res = await scanMA(ALL_TICKERS, { ma: 20, distance: 2, interval: '1d', direction: 'all' });
    return normalizeScheduledScanResult(res);
  }
  const { scanTickers } = require('./scanner');
  // Match the Capital Flow screen's visible default scan.
  const params = { minVolumeRatio: 1.5, minMarketCap: 1_000_000_000 };
  const res = await scanTickers(ALL_TICKERS, params);
  return normalizeScheduledScanResult(res);
}

function normalizeScheduledScanResult(scan) {
  const results = Array.isArray(scan) ? scan : Array.isArray(scan?.results) ? scan.results : [];
  const errors = Array.isArray(scan) || !Array.isArray(scan?.errors) ? [] : scan.errors;
  const uniqueSymbols = new Set(
    errors
      .map((symbol) =>
        String(symbol || '')
          .trim()
          .toUpperCase()
      )
      .filter(Boolean)
  );
  const scannedSymbols = Array.isArray(scan)
    ? results.length
    : Number(scan?.processed || scan?.checkedSymbols?.length || 0);
  const dataStatus =
    scan?.dataStatus ||
    (errors.length === 0
      ? 'complete'
      : scannedSymbols > 0 && uniqueSymbols.size >= scannedSymbols
        ? 'unavailable'
        : 'partial');
  return {
    results,
    errors,
    dataStatus,
    dataAsOf: scan?.dataAsOf || null,
  };
}

function payloadForType(scanType, scan) {
  const rawResults = Array.isArray(scan) ? scan : Array.isArray(scan?.rawResults) ? scan.rawResults : scan?.results;
  return marketSignalNotificationFor(rawResults);
}

const SCAN_URL = { capitalFlow: '/scanner', maScanner: '/ma', sectorMoving: '/flow' };

async function notifyScheduledUser(sched, scan) {
  const normalized = normalizeScheduledScanResult(scan);
  // The customer-facing rule is intentionally based on the scanner's actual
  // returned rows. A partial/stale status must not turn a non-empty result set
  // into a false "couldn't verify" notification. The row still carries its
  // own status for the detail view; only an actually empty result set uses the
  // unavailable copy.
  const results = Array.isArray(normalized.results) ? normalized.results : [];
  const rawResults = results;

  // Every fired schedule gets one short status notification. Any returned row
  // uses the normal signal copy; only a completely empty result set uses the
  // neutral retry message.
  const { title, body } = payloadForType(sched.scan_type, { ...normalized, rawResults, results });

  // Persist to the in-app bell FIRST, so the user has proof the scheduled
  // scan actually ran even if they never granted push permission (or the
  // push silently fails). This is the fix for "I scheduled a scan and
  // nothing happened" — previously the only output was a push, which is
  // invisible with no subscription. The notification carries the scan's own
  // results too, so tapping it (in-app or from the push) shows exactly what
  // that run found instead of dropping the user on the homepage as if
  // nothing had happened.
  // No `symbol` here — this is a digest of possibly many results (the body
  // says "N stocks moving right now"), so a single ticker would misrepresent
  // it as being about one stock. scanType is what the bell uses to label it.
  const notifId = await db.transaction(async (tx) => {
    if (!(await hasDeferredAccess(sched.user_id, tx))) return null;
    const current = await tx
      .prepare('SELECT * FROM scheduled_scans WHERE id = ? AND user_id = ? AND active = 1')
      .get(sched.id, sched.user_id);
    if (!current || current.scan_time !== sched.scan_time || current.scan_date !== sched.scan_date) return null;
    const completed = await tx
      .prepare(
        'UPDATE scheduled_scan_runs SET completed_at = ? WHERE run_key = ? AND claim_token = ? AND completed_at IS NULL AND lease_until > ?'
      )
      .run(Math.floor(Date.now() / 1000), sched.runKey, sched.claimToken, Math.floor(Date.now() / 1000));
    if (Number(completed.changes ?? completed.rowsAffected) !== 1) return null;
    const id = await require('./notifications').addNotification(
      sched.user_id,
      {
        title,
        body,
        scanType: sched.scan_type,
        results,
        dataStatus: normalized.dataStatus,
        dataAsOf: normalized.dataAsOf,
        pushPayload: {
          title,
          body,
          data: {
            scanType: sched.scan_type,
            resultCount: results.length,
            url: SCAN_URL[sched.scan_type] || '/scanner',
          },
        },
      },
      tx
    );
    await tx
      .prepare(
        'UPDATE scheduled_scans SET last_run_at = ?, last_result_count = ?, active = CASE WHEN scan_date IS NOT NULL THEN 0 ELSE active END WHERE id = ?'
      )
      .run(Math.floor(Date.now() / 1000), results.length, sched.id);
    await tx
      .prepare('UPDATE scheduled_scan_runs SET notification_id = ? WHERE run_key = ? AND claim_token = ?')
      .run(id, sched.runKey, sched.claimToken);
    return id;
  });
  if (!notifId || !(await hasDeferredAccess(sched.user_id))) return;

  let pushSummary = null;
  try {
    pushSummary = await require('./notificationOutbox').dispatchNotification(notifId);
  } catch (pushErr) {
    reportError(pushErr, '[ScheduledScans] Push failed');
  }

  const pushStatus =
    !pushSummary || !pushSummary.configured
      ? 'push unavailable'
      : pushSummary.devices === 0
        ? 'no push subscription'
        : `push delivered=${pushSummary.delivered}/${pushSummary.devices}`;
  console.log(
    `[ScheduledScans] scan_id=${sched.id} type=${sched.scan_type} status=${normalized.dataStatus} results=${results.length} → ${pushStatus}`
  );
}

async function runScheduledScansCycle(now = new Date()) {
  let rows;
  try {
    rows = await db.prepare('SELECT * FROM scheduled_scans WHERE active = 1').all();
  } catch (err) {
    reportError(err, '[ScheduledScans] DB error');
    return false;
  }

  const due = [];
  for (const schedule of rows) {
    if (!isScheduledScanDue(schedule, now)) continue;
    const claimed = await claimScheduledScan(schedule, now);
    if (claimed) due.push(claimed);
  }
  if (due.length === 0) return true;

  // Group by scan type → one scan each, fanned out to every subscriber.
  const byType = new Map();
  due.forEach((sched) => {
    if (!byType.has(sched.scan_type)) byType.set(sched.scan_type, []);
    byType.get(sched.scan_type).push(sched);
  });

  for (const [scanType, scheds] of byType) {
    let scan;
    try {
      scan = await runScanForType(scanType);
    } catch (err) {
      reportError(err, `[ScheduledScans] ${scanType} scan failed`);
      // A provider failure is a real user-visible outcome. Stamp and notify
      // the schedule instead of silently leaving it due for the next tick or
      // telling the user there were simply no signals.
      scan = {
        results: [],
        errors: ['PROVIDER_UNAVAILABLE'],
        dataStatus: 'unavailable',
        dataAsOf: null,
      };
    }
    // Fan out to every subscriber concurrently (bounded), so a 16:30 window
    // shared by hundreds of users clears in a fraction of the time a
    // sequential loop would take — and one slow/failed push never blocks the
    // rest.
    await mapWithConcurrency(scheds, 10, async (sched) => {
      try {
        await notifyScheduledUser(sched, scan);
      } catch (error) {
        // A rolled-back outcome remains runnable. If a commit actually
        // succeeded despite a lost response, the completed guard prevents
        // this release from reopening it or generating a duplicate.
        await db
          .prepare(
            'UPDATE scheduled_scan_runs SET lease_until = 0 WHERE run_key = ? AND claim_token = ? AND completed_at IS NULL'
          )
          .run(sched.runKey, sched.claimToken);
        throw error;
      }
    });
  }
  return true;
}

async function runCachedSchedulerTick(now = new Date(), options = {}) {
  if (schedulerTickPromise) return schedulerTickPromise;
  schedulerTickPromise = (async () => {
    if (!schedulerCache.loaded || schedulerCacheStale) {
      const loaded = await refreshScheduledScanCache();
      if (!loaded || schedulerCacheStale) return;
    }

    const minuteKey = schedulerMinuteKey(now);
    const dueScans = dueScheduledScanRows(now);
    if (dueScans.length > 0 && (options.force || lastScanAttemptMinute !== minuteKey)) {
      lastScanAttemptMinute = minuteKey;
      const completed = await runScheduledScansCycle(now);
      if (completed) {
        await refreshScheduledScanCache({ force: true });
      }
    }
  })();
  try {
    await schedulerTickPromise;
  } finally {
    schedulerTickPromise = null;
  }
}

async function runScheduledScans() {
  if (scheduledScanCycleRunning) return;
  scheduledScanCycleRunning = true;
  try {
    // Startup/manual reconciliation refreshes the cache once, then queries
    // schedule tables only when a cached schedule is due.
    await db.ready;
    await refreshScheduledScanCache({ force: true });
    await runCachedSchedulerTick(new Date(), { force: true });
  } finally {
    scheduledScanCycleRunning = false;
  }
}

function startScheduledScanRunner() {
  if (schedulerTimer) return;
  // Refresh once at boot for catch-up, then poll only the in-memory schedule
  // cache. This preserves the short delivery window without reading the DB
  // every minute when no task is due.
  runBackgroundTask(runScheduledScans).catch((err) => reportError(err, '[ScheduledScans] startup cycle failed'));
  schedulerTimer = backgroundInterval(() => {
    return runCachedSchedulerTick(new Date()).catch((err) =>
      reportError(err, '[ScheduledScans] scheduler tick failed')
    );
  }, SCHEDULER_POLL_MS);
  schedulerTimer.unref();
}

module.exports = {
  startScheduledScanRunner,
  runScheduledScans,
  runScheduledScansCycle,
  isScheduledScanDue,
  refreshScheduledScanCache,
  payloadForType,
  isDue,
  FIRE_WINDOW_MIN,
  israelToday,
  israelNowMinutes,
};
