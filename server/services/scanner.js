const yahooFinance = require('./yahoo');
const quoteCache = require('./quoteCache');
const finnhub = require('./finnhub');
const { fetchMassiveMetrics } = require('./massive');
const { getETMinutes, calculateRVOL } = require('./rvol');

// 10:00 ET: from here enough of the session has traded for RVOL to be stable.
const RVOL_FROM_ET_MINUTES = 10 * 60;
const { buildFinancialProvenance, CAPITAL_FLOW_SOURCES } = require('./financialProvenance');

// ── Slow-data caches ─────────────────────────────────────────────────────────
// Finnhub metric (52wk range, 10d avg vol, market cap) and the 7-day sparkline
// are both daily-update data — they cannot change minute-to-minute. Sector
// never changes. Caching these cuts Phase-2 API calls by ~75% on repeated
// scans without sacrificing accuracy. FMP is authoritative for a verified
// FMP quote row; Finnhub is only eligible to fill live quote fields when the
// baseline row came from a fallback provider.
const METRIC_TTL_MS = 24 * 60 * 60 * 1000; // 24 h — Finnhub metric
const SPARK_TTL_MS = 24 * 60 * 60 * 1000; // 24 h — sparkline closes
const SECTOR_TTL_MS = 7 * 24 * 60 * 60 * 1000; //  7 d — sector string
const METRIC_RECOVERY_CONCURRENCY = 4;
const MAX_METRIC_RECOVERY_SYMBOLS = 25;

const metricCache = new Map(); // symbol → { data, fetchedAt }
const sparkCache = new Map(); // symbol → { data, fetchedAt }
const sectorCache = new Map(); // symbol → { data, fetchedAt }
// Keep the enrichment fan-out bounded. A broad scan can produce many matches;
// starting four provider calls for every match at once creates an avoidable
// burst, increases rate-limit/cost risk, and makes one slow provider dominate
// the request. This limit preserves parallelism without turning the market
// data providers into an unbounded queue of sockets.
const ENRICH_CONCURRENCY = 20;

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);

  async function run() {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => run()));
  return results;
}

function finiteOrNull(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function slowGet(cache, symbol, ttl) {
  const e = cache.get(symbol);
  return e && Date.now() - e.fetchedAt < ttl ? e.data : null;
}
function slowSet(cache, symbol, data) {
  cache.set(symbol, { data, fetchedAt: Date.now() });
}

function sleep(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

async function enrichSector(symbol) {
  const cached = slowGet(sectorCache, symbol, SECTOR_TTL_MS);
  if (cached !== null) return cached;
  try {
    var summary = await yahooFinance.quoteSummary(symbol, {
      modules: ['assetProfile'],
    });
    const sector = summary.assetProfile && summary.assetProfile.sector ? summary.assetProfile.sector : 'N/A';
    slowSet(sectorCache, symbol, sector);
    return sector;
  } catch (e) {
    return 'N/A';
  }
}

async function scanTickers(tickers, options) {
  tickers = [
    ...new Set(
      tickers
        .filter((symbol) => typeof symbol === 'string')
        .map((symbol) => symbol.trim().toUpperCase())
        .filter(Boolean)
    ),
  ];
  options = options || {};
  var minVolumeRatio = options.minVolumeRatio ?? 2.5;
  var minMarketCap = options.minMarketCap ?? 1000000000;
  var minPrice = options.minPrice ?? 0;
  var maxPrice = options.maxPrice ?? 0;
  var minVolRaw = options.minVolRaw ?? '';
  var onProgress = options.onProgress;
  var onMatch = options.onMatch;

  function parseVol(str) {
    if (!str) return 0;
    var s = str.toString().toUpperCase().trim();
    var match = /^(\d+(?:\.\d+)?)([KMB])?$/.exec(s);
    if (!match) return 0;
    var multiplier = match[2] === 'B' ? 1e9 : match[2] === 'M' ? 1e6 : match[2] === 'K' ? 1e3 : 1;
    var value = Number(match[1]) * multiplier;
    return Number.isFinite(value) ? value : 0;
  }
  var minVolNum = parseVol(minVolRaw);

  var results = [];
  var errors = [];
  var checkedSymbols = [];

  function addError(symbol) {
    if (!errors.includes(symbol)) errors.push(symbol);
  }

  // ── Phase 1: batch-fetch all quotes (5–6 HTTP calls for 516 tickers) ────────
  if (onProgress) onProgress({ processed: 0, total: tickers.length, found: 0 });

  var quotesMap = await quoteCache.getQuotes(tickers, function (fetched, fetchTotal) {
    if (onProgress) {
      // Map fetch progress onto the first half of the progress bar
      var approx = Math.round((fetched / fetchTotal) * (tickers.length * 0.5));
      onProgress({ processed: approx, total: tickers.length, found: 0 });
    }
  });
  var quoteDataAsOf = quotesMap.dataAsOf || null;
  var staleQuoteSymbols = new Set(
    [
      ...(Array.isArray(quotesMap.staleSymbols) ? quotesMap.staleSymbols : []),
      ...(Array.isArray(quotesMap.providerStaleSymbols) ? quotesMap.providerStaleSymbols : []),
    ].map(function (symbol) {
      return String(symbol || '')
        .trim()
        .toUpperCase();
    })
  );
  var quoteDataStale =
    quotesMap.usedStaleFallback === true || Number(quotesMap.staleCount || 0) > 0 || staleQuoteSymbols.size > 0;

  // Yahoo can return a valid live quote while omitting a slow daily field
  // such as market cap. Recover only those rows through the Finnhub metric
  // pool, then use the verified Massive reference/daily aggregate source for
  // any still-missing slow field. A symbol with no live Yahoo quote remains
  // unavailable and is never turned into a synthetic scan result: Massive's
  // current account does not authorize live snapshots.
  const metricFallbackBySymbol = new Map();
  const metricRecoveryCandidates = [
    ...new Set(
      tickers.filter((symbol) => {
        const quote = quotesMap.get(
          String(symbol || '')
            .trim()
            .toUpperCase()
        );
        if (!quote) return false;
        const price = finiteOrNull(quote.regularMarketPrice);
        const volume = finiteOrNull(quote.regularMarketVolume);
        const avgVolume = finiteOrNull(quote.averageDailyVolume10Day);
        const marketCap = finiteOrNull(quote.marketCap);
        return (
          Number.isFinite(price) &&
          price > 0 &&
          Number.isFinite(volume) &&
          volume > 0 &&
          (!Number.isFinite(avgVolume) || avgVolume <= 0 || !Number.isFinite(marketCap) || marketCap <= 0)
        );
      })
    ),
  ].slice(0, MAX_METRIC_RECOVERY_SYMBOLS);
  if (metricRecoveryCandidates.length > 0) {
    await mapWithConcurrency(metricRecoveryCandidates, METRIC_RECOVERY_CONCURRENCY, async (symbol) => {
      const finnhubMetric = await finnhub.fetchFinnhubMetric(symbol);
      const needsMassive =
        !finnhubMetric || Number(finnhubMetric.avgVol10d) <= 0 || Number(finnhubMetric.marketCap) <= 0;
      const massiveMetric = needsMassive ? await fetchMassiveMetrics(symbol) : null;
      if (finnhubMetric || massiveMetric) {
        metricFallbackBySymbol.set(String(symbol).trim().toUpperCase(), {
          ...(finnhubMetric || {}),
          ...(Number(finnhubMetric?.avgVol10d) > 0 ? {} : { avgVol10d: massiveMetric?.avgVol10d }),
          ...(Number(finnhubMetric?.marketCap) > 0 ? {} : { marketCap: massiveMetric?.marketCap }),
          metricSource:
            finnhubMetric && massiveMetric
              ? 'Finnhub + Massive'
              : finnhubMetric
                ? 'Finnhub'
                : massiveMetric
                  ? 'Massive'
                  : null,
        });
      }
    });
  }

  // ── Filter in memory — no more per-ticker HTTP calls ─────────────────────────
  var etMins = getETMinutes();

  tickers.forEach(function (symbol) {
    var normalizedInputSymbol = String(symbol || '')
      .trim()
      .toUpperCase();
    var quote = quotesMap.get(normalizedInputSymbol);
    if (!quote) {
      addError(symbol);
      return;
    }

    // A symbol is considered checked only when every field needed to decide
    // the Capital Flow floor is present. This distinction is consumed by the
    // scheduled Radar evaluator: a missing quote must not be interpreted as a
    // real negative signal and must not re-arm an existing match.
    var quotePrice = finiteOrNull(quote.regularMarketPrice);
    var quoteVolume = finiteOrNull(quote.regularMarketVolume);
    var metricFallback = metricFallbackBySymbol.get(normalizedInputSymbol) || null;
    var rawAvgVolume = finiteOrNull(quote.averageDailyVolume10Day);
    var rawMarketCap = finiteOrNull(quote.marketCap);
    var avgVolume = rawAvgVolume > 0 ? rawAvgVolume : finiteOrNull(metricFallback?.avgVol10d);
    var quoteMarketCap = rawMarketCap > 0 ? rawMarketCap : finiteOrNull(metricFallback?.marketCap);
    if (
      !Number.isFinite(quotePrice) ||
      quotePrice <= 0 ||
      !Number.isFinite(quoteVolume) ||
      quoteVolume <= 0 ||
      !Number.isFinite(avgVolume) ||
      avgVolume <= 0 ||
      !Number.isFinite(quoteMarketCap) ||
      quoteMarketCap <= 0 ||
      (quote.currency != null && quote.currency !== 'USD')
    ) {
      addError(symbol);
      return;
    }

    checkedSymbols.push(
      String(quote.symbol || symbol)
        .trim()
        .toUpperCase()
    );
    if (quoteMarketCap < minMarketCap) return;

    // The minimum ratio is checked against the same figure the results show.
    // During the session that is the time-adjusted RVOL (today's volume so far
    // against what normally trades by this hour); comparing a partial day with
    // a full-day average would hide most real spikes until the close. Before
    // 10:00 ET too little has traded for a stable estimate, so the plain ratio
    // is used instead.
    var dailyRatio = Math.round((quoteVolume / avgVolume) * 100) / 100;
    var rvol = etMins >= RVOL_FROM_ET_MINUTES ? calculateRVOL(quoteVolume, avgVolume, etMins) : null;
    var volumeRatio = rvol != null ? rvol : dailyRatio;
    if (volumeRatio < minVolumeRatio) return;

    var price = quotePrice;
    if (minPrice > 0 && price < minPrice) return;
    if (maxPrice > 0 && price > maxPrice) return;
    if (minVolNum > 0 && quoteVolume < minVolNum) return;

    var match = {
      symbol: quote.symbol,
      name: quote.shortName || quote.longName || symbol,
      price: price,
      change: finiteOrNull(quote.regularMarketChangePercent),
      volume: quoteVolume,
      avgVolume: avgVolume,
      volumeRatio: volumeRatio,
      dailyRatio: dailyRatio,
      rvol: rvol,
      marketCap: quoteMarketCap,
      sector: 'Pending',
      exchange: quote.exchange || 'N/A',
      quoteProvider: quote.quoteProvider || 'Yahoo Finance',
      quoteAsOf:
        quoteCache.providerTimestampMs(quote) === null
          ? null
          : new Date(quoteCache.providerTimestampMs(quote)).toISOString(),
      dayHigh: finiteOrNull(quote.regularMarketDayHigh),
      dayLow: finiteOrNull(quote.regularMarketDayLow),
      prevClose: finiteOrNull(quote.regularMarketPreviousClose),
      fiftyTwoWeekHigh: finiteOrNull(quote.fiftyTwoWeekHigh),
      fiftyTwoWeekLow: finiteOrNull(quote.fiftyTwoWeekLow),
      floatShares: finiteOrNull(quote.floatShares),
      shortPercent: finiteOrNull(quote.shortPercentOfFloat),
      sparkline: [],
      quoteDataStatus: staleQuoteSymbols.has(
        String(quote.symbol || symbol)
          .trim()
          .toUpperCase()
      )
        ? 'stale'
        : 'complete',
    };

    results.push(match);
    if (onMatch) onMatch(match);
  });

  if (onProgress) onProgress({ processed: tickers.length, total: tickers.length, found: results.length });

  // ── Phase 2: enrich matches with optional Finnhub + sparkline + sector ──────
  // FMP is the authoritative quote source whenever Phase 1 verified the row.
  // Do not overwrite an FMP price/change with a second provider. Finnhub quote
  // data is only a fallback for rows that entered through Yahoo or another
  // non-FMP baseline provider.
  // Metric, sparkline, and sector are served from slow caches (24h / 7d) and
  // only fetched from the network when the cache entry is missing or expired.
  // This is the slow half of a scan (real per-match network calls, one at a
  // time per match) — Phase 1 had onProgress calls throughout, but until now
  // Phase 2 reported nothing at all, so the progress bar sat frozen at 100%
  // of Phase 1's range for however long enrichment actually took.
  var enrichedCount = 0;
  var enrichTotal = results.length || 1;
  await mapWithConcurrency(results, ENRICH_CONCURRENCY, async function (r) {
    try {
      var fQuotePromise = r.quoteProvider === 'FMP' ? Promise.resolve(null) : finnhub.fetchFinnhubQuote(r.symbol);

      // Slow data — resolve from cache or fetch once per day
      var cachedMetric = slowGet(metricCache, r.symbol, METRIC_TTL_MS);
      var metricPromise =
        cachedMetric !== null
          ? Promise.resolve(cachedMetric)
          : finnhub.fetchFinnhubMetric(r.symbol).then(function (m) {
              if (m) slowSet(metricCache, r.symbol, m);
              return m;
            });

      var cachedSpark = slowGet(sparkCache, r.symbol, SPARK_TTL_MS);
      var sparkPromise =
        cachedSpark !== null
          ? Promise.resolve(cachedSpark)
          : yahooFinance
              .chart(r.symbol, {
                period1: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000),
                interval: '1d',
              })
              .then(function (chart) {
                var closes = (chart && chart.quotes ? chart.quotes : [])
                  .filter(function (d) {
                    return d.close != null;
                  })
                  .sort(function (a, b) {
                    return new Date(a.date) - new Date(b.date);
                  })
                  .slice(-7)
                  .map(function (d) {
                    return d.close;
                  });
                slowSet(sparkCache, r.symbol, closes);
                return closes;
              });

      var resolved = await Promise.all([fQuotePromise, metricPromise, sparkPromise, enrichSector(r.symbol)]);
      var fQuote = resolved[0];
      var fMetric = resolved[1];
      var sparkline = resolved[2];
      var sector = resolved[3];

      if (
        fQuote &&
        fQuote.dataStatus === 'complete' &&
        fQuote.price > 0 &&
        !quoteCache.isProviderTimestampStale({ regularMarketTime: fQuote.dataAsOf }) &&
        Date.parse(fQuote.dataAsOf) >= Date.parse(r.quoteAsOf)
      ) {
        // Cross-validate Finnhub price against the Yahoo baseline. A >25%
        // divergence almost certainly means Finnhub handed back a stale close
        // or a bad feed value — in that case keep the Yahoo price and log the
        // anomaly. Keep the associated change/range fields from the same
        // accepted observation instead of mixing a rejected feed into it.
        const yahooBasePrice = r.price;
        const priceDivergence = yahooBasePrice > 0 ? Math.abs(fQuote.price - yahooBasePrice) / yahooBasePrice : 0;
        if (priceDivergence > 0.25) {
          console.warn(
            `[Scanner] Price divergence rejected for ${r.symbol}: ` +
              `Yahoo=${yahooBasePrice.toFixed(2)} Finnhub=${fQuote.price.toFixed(2)} ` +
              `(${(priceDivergence * 100).toFixed(1)}% diff)`
          );
        } else {
          r.price = fQuote.price;
          r.priceAsOf = fQuote.dataAsOf;
          r.priceProvider = 'Finnhub';
          if (fQuote.change !== null) r.change = fQuote.change;
          if (fQuote.dayHigh !== null) r.dayHigh = fQuote.dayHigh;
          if (fQuote.dayLow !== null) r.dayLow = fQuote.dayLow;
          if (fQuote.prevClose !== null) r.prevClose = fQuote.prevClose;
        }
      }

      if (fMetric) {
        if (fMetric.weekHigh52 > 0) r.fiftyTwoWeekHigh = fMetric.weekHigh52;
        if (fMetric.weekLow52 > 0) r.fiftyTwoWeekLow = fMetric.weekLow52;
        // Phase 1 already verified market cap and the matching volume
        // baseline. Optional metrics must not replace those required inputs
        // with a differently defined/undated average or change a valid hit.
      }

      r.sparkline = Array.isArray(sparkline) ? sparkline : [];
      r.sector = sector;
    } catch (e) {
      r.sector = 'N/A';
    } finally {
      enrichedCount++;
      if (onProgress) {
        // Second half of the bar — mirrors Phase 1's "first half" mapping.
        var enrichApprox = Math.round((enrichedCount / enrichTotal) * (tickers.length * 0.5));
        onProgress({
          processed: Math.round(tickers.length * 0.5) + enrichApprox,
          total: tickers.length,
          found: results.length,
        });
      }
    }
  });

  // Re-filter after enrichment — strict validation, no bad data reaches the user
  results = results.filter(function (r) {
    if (!r.price || r.price <= 0) return false;
    if (!r.volume || r.volume <= 0) return false;
    if (!r.avgVolume || r.avgVolume <= 0) return false;
    if (!r.volumeRatio || r.volumeRatio <= 0) return false;
    if (r.volumeRatio < minVolumeRatio) return false;
    if (minPrice > 0 && r.price < minPrice) return false;
    if (maxPrice > 0 && r.price > maxPrice) return false;
    if (minVolNum > 0 && r.volume < minVolNum) return false;
    if (r.marketCap < minMarketCap) return false;
    return true;
  });

  results.sort(function (a, b) {
    return b.volumeRatio - a.volumeRatio;
  });

  var dataStatus =
    errors.length === 0
      ? 'complete'
      : errors.length >=
          new Set(
            tickers.map((symbol) =>
              String(symbol || '')
                .trim()
                .toUpperCase()
            )
          ).size
        ? 'unavailable'
        : 'partial';
  // A stale quote may still be usable for a best-effort result, but it is not
  // a complete market-data verification. Keep the existing public status
  // vocabulary so every caller renders the warning path consistently.
  if (dataStatus === 'complete' && quoteDataStale) dataStatus = 'partial';

  return {
    results: results,
    errors: errors,
    checkedSymbols: [...new Set(checkedSymbols)],
    // An all-symbol failure is not a valid empty scan. Mark it unavailable so
    // scheduled jobs and Radar never present a provider outage as "no hits".
    dataStatus,
    quoteDataStatus: quoteDataStale ? 'stale' : quotesMap.providerFailure ? 'unavailable' : 'complete',
    staleCount: Number(quotesMap.staleCount || 0),
    staleSymbols: [...staleQuoteSymbols],
    metricFallbackSymbols: [...metricFallbackBySymbol.keys()],
    dataAsOf: quoteDataAsOf,
    quoteProvider: quotesMap.fallbackProvider || 'Yahoo Finance',
    dataProvenance: buildFinancialProvenance({
      dataAsOf: quoteDataAsOf || null,
      status: dataStatus,
      quoteStatus: quoteDataStale ? 'stale' : quotesMap.providerFailure ? 'unavailable' : 'complete',
      sources: CAPITAL_FLOW_SOURCES.map(function (source) {
        return {
          ...source,
          provider: source.role === 'quote baseline' ? quotesMap.fallbackProvider || source.provider : source.provider,
          asOf: source.role === 'quote baseline' ? quoteDataAsOf || null : null,
          status:
            source.role === 'quote baseline'
              ? quoteDataStale
                ? 'stale'
                : quotesMap.providerFailure
                  ? 'unavailable'
                  : 'complete'
              : source.role === 'metric fallback'
                ? metricFallbackBySymbol.size > 0
                  ? 'complete'
                  : 'unknown'
                : 'unknown',
        };
      }),
    }),
    processed: tickers.length,
  };
}

async function quickScan(symbols, options) {
  symbols = [
    ...new Set(
      symbols
        .filter((symbol) => typeof symbol === 'string')
        .map((symbol) => symbol.trim().toUpperCase())
        .filter(Boolean)
    ),
  ];
  options = options || {};
  var quotesMap = await quoteCache.getQuotes(symbols);
  var results = [];

  symbols.forEach(function (symbol) {
    var normalizedSymbol = String(symbol || '')
      .trim()
      .toUpperCase();
    var quote = quotesMap.get(normalizedSymbol);
    if (
      !quote ||
      finiteOrNull(quote.regularMarketVolume) <= 0 ||
      finiteOrNull(quote.regularMarketPrice) <= 0 ||
      (quote.currency != null && quote.currency !== 'USD')
    ) {
      return;
    }

    var avgVolume = finiteOrNull(quote.averageDailyVolume10Day);
    var volumeRatio = avgVolume > 0 ? Math.round((quote.regularMarketVolume / avgVolume) * 100) / 100 : null;

    results.push({
      symbol: quote.symbol,
      quoteAsOf:
        quoteCache.providerTimestampMs(quote) === null
          ? null
          : new Date(quoteCache.providerTimestampMs(quote)).toISOString(),
      quoteDataStatus: [...(quotesMap.staleSymbols || []), ...(quotesMap.providerStaleSymbols || [])].some(
        (value) => String(value).trim().toUpperCase() === normalizedSymbol
      )
        ? 'stale'
        : 'complete',
      name: quote.shortName || quote.longName || normalizedSymbol,
      price: finiteOrNull(quote.regularMarketPrice),
      change: finiteOrNull(quote.regularMarketChangePercent),
      volume: quote.regularMarketVolume,
      avgVolume: avgVolume,
      volumeRatio: volumeRatio,
      marketCap: finiteOrNull(quote.marketCap),
      sector: 'N/A',
      exchange: quote.exchange || 'N/A',
      dayHigh: finiteOrNull(quote.regularMarketDayHigh),
      dayLow: finiteOrNull(quote.regularMarketDayLow),
      prevClose: finiteOrNull(quote.regularMarketPreviousClose),
      fiftyTwoWeekHigh: finiteOrNull(quote.fiftyTwoWeekHigh),
      fiftyTwoWeekLow: finiteOrNull(quote.fiftyTwoWeekLow),
    });
  });

  if (!options.withMetadata) return results;

  const quoteDataStatus =
    quotesMap.usedStaleFallback === true ||
    Number(quotesMap.staleCount || 0) > 0 ||
    (Array.isArray(quotesMap.providerStaleSymbols) && quotesMap.providerStaleSymbols.length > 0)
      ? 'stale'
      : quotesMap.providerFailure
        ? 'unavailable'
        : 'complete';
  const dataStatus =
    quotesMap.providerFailure && results.length === 0
      ? 'unavailable'
      : quoteDataStatus !== 'complete' || results.length < symbols.length
        ? 'partial'
        : 'complete';
  return {
    results,
    dataStatus,
    quoteDataStatus,
    staleCount: Number(quotesMap.staleCount || 0),
    dataAsOf: quotesMap.dataAsOf || null,
  };
}

module.exports = { sleep, enrichSector, scanTickers, quickScan, mapWithConcurrency, ENRICH_CONCURRENCY };
