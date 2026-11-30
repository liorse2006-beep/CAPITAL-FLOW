const express = require('express');
const { getSnapshots } = require('../stocks/store');
const { SYMBOLS } = require('../stocks/universe');
const { ETFS } = require('../stocks/etfs');
const { reportError } = require('../utils/reportError');

// A small "market at the last close" summary for the opening state of each
// app screen. Built only from the daily snapshot table, so it never calls a
// market-data provider and never uses a customer's scan quota.
const router = express.Router();
const STOCKS = new Set(SYMBOLS);
const SECTOR_ETFS = ETFS.filter(
  (etf) => etf.symbol !== 'SPY' && etf.symbol !== 'QQQ' && etf.symbol !== 'DIA' && etf.symbol !== 'IWM'
);
const TTL_MS = 10 * 60 * 1000;
let cached = null;
let cachedAt = 0;

const round = (value, digits = 2) =>
  typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

function brief(s, extra = {}) {
  return { symbol: s.symbol, name: s.name || s.symbol, price: round(s.price), changePct: round(s.changePct), ...extra };
}

function buildHighlights(all) {
  const stocks = [...all.values()].filter((s) => STOCKS.has(s.symbol) && s.price && s.session);
  const session = stocks.reduce((latest, s) => (s.session > latest ? s.session : latest), '');
  const current = stocks.filter((s) => s.session === session);

  const topVolume = current
    .filter((s) => s.volume && s.avgVolume3m && (s.marketCap || 0) >= 1e9)
    .map((s) => ({ s, rvol: s.volume / s.avgVolume3m }))
    .sort((a, b) => b.rvol - a.rvol)
    .slice(0, 3)
    .map(({ s, rvol }) => brief(s, { rvol: round(rvol) }));

  const nearMa150 = current
    .filter((s) => s.sma150)
    .map((s) => ({ s, distance: (s.price / s.sma150 - 1) * 100 }))
    .filter(({ distance }) => Math.abs(distance) <= 2)
    .sort((a, b) => (b.s.marketCap || 0) - (a.s.marketCap || 0));

  const sectors = SECTOR_ETFS.map((etf) => all.get(etf.symbol))
    .filter((s) => s && s.price && s.session === session)
    .map((s) => ({
      symbol: s.symbol,
      change: round(s.changePct),
      volume: s.volume || null,
      volRatio: s.volume && s.avgVolume3m ? round(s.volume / s.avgVolume3m) : null,
    }));

  return {
    session: session || null,
    topVolume,
    nearMa150: {
      count: nearMa150.length,
      examples: nearMa150.slice(0, 3).map(({ s, distance }) => brief(s, { distance: round(distance) })),
    },
    sectors,
  };
}

router.get('/highlights', async (req, res) => {
  try {
    if (!cached || Date.now() - cachedAt > TTL_MS) {
      cached = buildHighlights(await getSnapshots());
      cachedAt = Date.now();
    }
    res.set('Cache-Control', 'public, max-age=600');
    res.json(cached);
  } catch (error) {
    reportError(error, '[highlights]');
    res.status(503).json({ error: 'Highlights are temporarily unavailable' });
  }
});

module.exports = { router, buildHighlights };
