const router = require('express').Router();
const { requirePremiumOrTrial } = require('../middleware/authMiddleware');
const { scanLimiter } = require('../middleware/rateLimiters');
const quoteCache = require('../services/quoteCache');
const { loadFundamentalsReport } = require('../services/fundamentalsReport');
const { reportError } = require('../utils/reportError');
const { buildFinancialProvenance, FUNDAMENTALS_SOURCES } = require('../services/financialProvenance');
const { createTTLCache } = require('../utils/ttlCache');

const SYMBOL_RE = /^[A-Z0-9.-]{1,10}$/;

// Short-lived per-symbol cache — a customer re-checking the same ticker a
// few minutes later (or two customers looking up the same hot name) costs
// nothing extra. Fundamentals don't move intraday, so this can be generous.
const CACHE_TTL_MS = 10 * 60 * 1000;
const resultCache = createTTLCache(CACHE_TTL_MS);

// Fundamentals is a single-ticker lookup, by the customer's own choice —
// not a universe scan. "on the whole market" was the first version of this
// feature; it got replaced with this because the customer wants to pull up
// one company they're already looking at, not browse a table of hundreds.
// The page follows the "Ultimate Analysis" research protocol: reported
// filings, growth and cash quality, capital allocation, red flags and
// valuation in context (see services/fundamentalsReport.js). Premium/Elite,
// and open to free accounts during their 7-day trial (requirePremiumOrTrial).
router.get('/fundamentals', requirePremiumOrTrial, scanLimiter, async (req, res) => {
  const symbol = String(req.query.symbol || '')
    .toUpperCase()
    .trim();
  if (!SYMBOL_RE.test(symbol)) return res.status(400).json({ error: 'Invalid symbol' });

  const cached = resultCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json({
      result: cached.result,
      scanTime: cached.scanTime,
      dataStatus: cached.dataStatus,
      quoteDataStatus: cached.quoteDataStatus,
      staleCount: cached.staleCount,
      dataAsOf: cached.dataAsOf,
      dataProvenance: buildFinancialProvenance({
        dataAsOf: cached.dataAsOf,
        capturedAt: cached.scanTime,
        status: cached.dataStatus,
        quoteStatus: cached.quoteDataStatus,
        sources: FUNDAMENTALS_SOURCES.map((source) => ({
          ...source,
          asOf: source.provider === 'Yahoo Finance' ? cached.dataAsOf : null,
          status: source.provider === 'Yahoo Finance' ? cached.quoteDataStatus : 'unknown',
        })),
      }),
      fromCache: true,
    });
  }

  try {
    const quotes = await quoteCache.getQuotes([symbol]);
    const quote = quotes.get(symbol);
    const quoteDataStatus =
      quotes.usedStaleFallback === true || Number(quotes.staleCount || 0) > 0
        ? 'stale'
        : quotes.providerFailure
          ? 'unavailable'
          : 'complete';
    const dataAsOf = quotes.dataAsOf || null;
    const staleCount = Number(quotes.staleCount || 0);
    if (!quote || !quote.regularMarketPrice) {
      if (quoteDataStatus === 'unavailable') {
        return res.status(503).json({
          error: 'Market data is temporarily unavailable. Please try again in a few minutes.',
          dataStatus: 'unavailable',
          quoteDataStatus,
          dataAsOf,
          dataProvenance: buildFinancialProvenance({
            dataAsOf,
            capturedAt: new Date().toISOString(),
            status: 'unavailable',
            quoteStatus: quoteDataStatus,
            sources: FUNDAMENTALS_SOURCES.map((source) => ({
              ...source,
              asOf: source.provider === 'Yahoo Finance' ? dataAsOf : null,
              status: source.provider === 'Yahoo Finance' ? quoteDataStatus : 'unknown',
            })),
          }),
        });
      }
      return res
        .status(404)
        .json({ error: 'No data found for ' + symbol + ' (delisted, too small, or an unknown ticker)' });
    }

    const { report, failed, hasFilings } = await loadFundamentalsReport(symbol);
    const result = {
      symbol,
      name: quote.longName || quote.shortName || symbol,
      price: quote.regularMarketPrice,
      change: quote.regularMarketChangePercent ?? null,
      hasFilings,
      report,
      // Sources that failed to answer right now (not ones with nothing to
      // report): the page asks to try again instead of showing gaps as final.
      unverified: { report: failed.length > 0 },
    };
    const dataStatus = failed.length || quoteDataStatus !== 'complete' ? 'partial' : 'complete';
    const scanTime = new Date().toISOString();
    // A result with sources that failed to answer is not cached: a retry
    // must reach the providers instead of replaying the same partial answer.
    if (!failed.length)
      resultCache.set(symbol, {
        result,
        scanTime,
        dataStatus,
        quoteDataStatus,
        staleCount,
        dataAsOf,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });

    res.json({
      result,
      scanTime,
      dataStatus,
      quoteDataStatus,
      staleCount,
      dataAsOf,
      dataProvenance: buildFinancialProvenance({
        dataAsOf,
        capturedAt: scanTime,
        status: dataStatus,
        quoteStatus: quoteDataStatus,
        sources: FUNDAMENTALS_SOURCES.map((source) => ({
          ...source,
          asOf: source.provider === 'Yahoo Finance' ? dataAsOf : null,
          status: source.provider === 'Yahoo Finance' ? quoteDataStatus : 'unknown',
        })),
      }),
    });
  } catch (err) {
    reportError(err, '[fundamentals-lookup]');
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
