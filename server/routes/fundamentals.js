const router = require('express').Router();
const { requirePremiumOrTrial } = require('../middleware/authMiddleware');
const { scanLimiter } = require('../middleware/rateLimiters');
const { scanFundamentals } = require('../services/fundamentalsScanner');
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
// Premium/Elite feature (see tierFeatures.js — "Float & short interest
// data" was already advertised there before this existed) — also opened up,
// unlimited, to free accounts during their 7-day trial (requirePremiumOrTrial).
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
    const { results, dataStatus, quoteDataStatus, staleCount, dataAsOf } = await scanFundamentals([symbol]);
    if (!results.length) {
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

    const scanTime = new Date().toISOString();
    // A result with fields a provider failed to answer is not cached: the
    // screen tells the customer to try again, and a retry must reach the
    // providers instead of replaying the same partial answer for 10 minutes.
    const partial = Object.values(results[0].unverified || {}).some(Boolean);
    if (!partial)
      resultCache.set(symbol, {
        result: results[0],
        scanTime,
        dataStatus,
        quoteDataStatus,
        staleCount,
        dataAsOf,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });

    res.json({
      result: results[0],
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
