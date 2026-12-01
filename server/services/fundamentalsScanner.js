// Fundamentals lookup — swing-trading-relevant company data (Float, Short
// Interest, current/forward P/E, PEG, Debt/Equity, 5-year revenue growth, next earnings date) for
// a ticker the customer picked themselves. Deliberately NOT the same
// institutional ownership, no multi-year balance-sheet detail — just the
// handful of numbers that matter for a position measured in days-to-weeks,
// not years. And deliberately no market-cap floor here either — if the
// customer typed in a specific ticker, that's their call, not this
// service's to second-guess.
//
// Two failure modes get told apart on purpose, never collapsed into one
// "—": a field the data source genuinely doesn't report (a pre-revenue
// company with no P/E) stays a permanent "—", while a source that just
// failed to answer right now (network hiccup, rate limit) is flagged as
// unverified so the UI can say "try again in a few minutes" instead of
// silently showing an incomplete result as if it were the whole truth.
//
// Accessed via the module object (quoteCache.getQuotes(...), finnhub.fetchFinnhubMetric(...))
// rather than destructured — a destructured const captures the function
// reference at require-time, which test mocks (t.mock.method(mod, 'fn', ...))
// can never reach since they replace the property on the module object itself.
const yahooFinance = require('./yahoo');
const quoteCache = require('./quoteCache');
const finnhub = require('./finnhub');
const { buildFinancialProvenance, FUNDAMENTALS_SOURCES } = require('./financialProvenance');
const { createTTLCache } = require('../utils/ttlCache');

// Finnhub's 24h-cached metric=all payload carries P/E, debt/equity, and 5yr
// revenue growth (see finnhub.js's fetchFinnhubMetric) — no separate Yahoo
// call for those. Float, short interest, forward P/E, PEG, and next earnings date all live in
// one combined Yahoo quoteSummary call instead (defaultKeyStatistics +
// calendarEvents) — one request instead of two, same 24h cache.
const METRIC_TTL_MS = 24 * 60 * 60 * 1000;
const metricCache = createTTLCache(METRIC_TTL_MS);
const keyStatsCache = createTTLCache(METRIC_TTL_MS);

function slowGet(cache, symbol) {
  return cache.get(symbol) ?? null;
}
function slowSet(cache, symbol, data) {
  cache.set(symbol, data);
}

function numericValue(value) {
  var raw = typeof value === 'number' ? value : value && typeof value.raw === 'number' ? value.raw : NaN;
  return Number.isFinite(raw) ? raw : null;
}

// Returns null only when Yahoo genuinely has no such data for this symbol
// (a real, successful response with empty fields) — throws are left to the
// caller, which is what distinguishes "not reported" from "couldn't check".
// The provider keeps returning the last report date until the next one is
// announced, so only a date from today onward counts as the next report.
function nextUpcomingDate(dates) {
  if (!Array.isArray(dates)) return null;
  var today = new Date().toISOString().slice(0, 10);
  var upcoming = dates
    .map(function (d) {
      var t = new Date(d);
      return Number.isNaN(t.getTime()) ? null : t.toISOString().slice(0, 10);
    })
    .filter(function (d) {
      return d && d >= today;
    })
    .sort();
  return upcoming.length ? upcoming[0] : null;
}

async function fetchKeyStatsAndEarnings(symbol) {
  var summary = await yahooFinance.quoteSummary(symbol, { modules: ['defaultKeyStatistics', 'calendarEvents'] });
  var stats = summary.defaultKeyStatistics || {};
  var dates = summary.calendarEvents && summary.calendarEvents.earnings && summary.calendarEvents.earnings.earningsDate;
  return {
    floatShares: numericValue(stats.floatShares),
    shortPercent: numericValue(stats.shortPercentOfFloat),
    forwardPE: numericValue(stats.forwardPE),
    pegRatio: numericValue(stats.pegRatio),
    nextEarningsDate: nextUpcomingDate(dates),
  };
}

// tickers is normally a single-element array (one lookup per customer
// request) but stays array-in/array-out for testability and in case a
// future caller ever needs to batch a few at once.
async function scanFundamentals(tickers) {
  var results = [];
  var errors = [];
  var incomplete = false;

  var quotesMap = await quoteCache.getQuotes(tickers);
  var quoteDataStale = quotesMap.usedStaleFallback === true || Number(quotesMap.staleCount || 0) > 0;

  var candidates = [];
  tickers.forEach(function (symbol) {
    var quote = quotesMap.get(symbol);
    if (!quote || !quote.regularMarketPrice) {
      errors.push(symbol);
      return;
    }
    candidates.push({ symbol: symbol, quote: quote });
  });

  await Promise.all(
    candidates.map(async function (c) {
      var metricFailed = false;
      var keyStatsFailed = false;

      var cachedMetric = slowGet(metricCache, c.symbol);
      var metricPromise =
        cachedMetric !== null
          ? Promise.resolve(cachedMetric)
          : finnhub
              .fetchFinnhubMetric(c.symbol)
              .then(function (value) {
                if (value === null) metricFailed = true;
                return value;
              })
              .catch(function () {
                metricFailed = true;
                return null;
              });

      var cachedKeyStats = slowGet(keyStatsCache, c.symbol);
      var keyStatsPromise =
        cachedKeyStats !== null
          ? Promise.resolve(cachedKeyStats)
          : fetchKeyStatsAndEarnings(c.symbol).catch(function () {
              keyStatsFailed = true;
              return null;
            });

      var resolved = await Promise.all([metricPromise, keyStatsPromise]);
      var metric = resolved[0];
      var keyStats = resolved[1];
      if (metricFailed || keyStatsFailed) incomplete = true;
      if (metric && cachedMetric === null) slowSet(metricCache, c.symbol, metric);
      if (keyStats && cachedKeyStats === null) slowSet(keyStatsCache, c.symbol, keyStats);

      results.push({
        symbol: c.symbol,
        name: c.quote.shortName || c.quote.longName || c.symbol,
        price: c.quote.regularMarketPrice,
        change: c.quote.regularMarketChangePercent ?? null,
        marketCap: c.quote.marketCap ?? null,
        // null means the source reported no value for this company —
        // rendered as "—", never a fabricated number. `Unverified` (below)
        // is a separate, distinct case: the source failed to answer at all.
        floatShares: keyStats?.floatShares ?? null,
        shortPercent: keyStats?.shortPercent ?? null,
        nextEarningsDate: (keyStats && keyStats.nextEarningsDate) || null,
        peRatio: metric?.peRatio ?? null,
        // Keep forward P/E and PEG as raw provider values. The UI places
        // forward P/E inside the current P/E tile, while PEG remains a
        // separately selectable metric.
        forwardPE: keyStats?.forwardPE ?? null,
        pegRatio: keyStats?.pegRatio ?? null,
        debtToEquity: metric?.debtToEquity ?? null,
        revenueGrowth5Y: metric && metric.revenueGrowth5Y != null ? metric.revenueGrowth5Y : null,
        // Which groups genuinely failed to load (network/API error) rather
        // than just having nothing to report — the UI shows these as "not
        // verified — try again in a few minutes", not as "—".
        unverified: {
          peRatio: metricFailed,
          debtToEquity: metricFailed,
          revenueGrowth5Y: metricFailed,
          floatShares: keyStatsFailed,
          shortPercent: keyStatsFailed,
          forwardPE: keyStatsFailed,
          pegRatio: keyStatsFailed,
          nextEarningsDate: keyStatsFailed,
        },
      });
    })
  );

  return {
    results: results,
    errors: errors,
    dataStatus: errors.length ? 'unavailable' : quoteDataStale || incomplete ? 'partial' : 'complete',
    quoteDataStatus: quoteDataStale ? 'stale' : quotesMap.providerFailure ? 'unavailable' : 'complete',
    staleCount: Number(quotesMap.staleCount || 0),
    dataAsOf: quotesMap.dataAsOf || null,
    dataProvenance: buildFinancialProvenance({
      dataAsOf: quotesMap.dataAsOf || null,
      status: errors.length ? 'unavailable' : quoteDataStale || incomplete ? 'partial' : 'complete',
      quoteStatus: quoteDataStale ? 'stale' : quotesMap.providerFailure ? 'unavailable' : 'complete',
      sources: FUNDAMENTALS_SOURCES.map((source) => ({
        ...source,
        asOf: source.provider === 'Yahoo Finance' ? quotesMap.dataAsOf || null : null,
        status:
          source.provider === 'Yahoo Finance'
            ? quoteDataStale
              ? 'stale'
              : quotesMap.providerFailure
                ? 'unavailable'
                : 'complete'
            : 'unknown',
      })),
    }),
  };
}

module.exports = { scanFundamentals };
