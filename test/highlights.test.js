const test = require('node:test');
const assert = require('node:assert');
const { buildHighlights } = require('../server/routes/highlights');

function stock(symbol, extra) {
  return {
    symbol,
    name: symbol + ' Inc.',
    session: '2026-11-27',
    price: 100,
    changePct: 1.5,
    volume: 1e6,
    avgVolume3m: 1e6,
    marketCap: 5e9,
    sma150: 140,
    ...extra,
  };
}

test('highlights pick the biggest volume spikes, stocks near the 150-day average and sector funds', () => {
  const all = new Map(
    [
      stock('AAPL', { volume: 3e6 }),
      stock('MSFT', { volume: 2e6 }),
      stock('NVDA', { volume: 5e6, marketCap: 5e8 }),
      stock('AMZN', { sma150: 99 }),
      stock('TSLA', { session: '2026-11-26', volume: 9e6 }),
      { symbol: 'XLK', session: '2026-11-27', price: 200, changePct: -0.8, volume: 2e6, avgVolume3m: 1e6 },
    ].map((s) => [s.symbol, s])
  );
  const h = buildHighlights(all);
  assert.strictEqual(h.session, '2026-11-27');
  assert.deepStrictEqual(
    h.topVolume.map((s) => s.symbol),
    ['AAPL', 'MSFT', 'AMZN'],
    'small caps and stale sessions are left out'
  );
  assert.strictEqual(h.topVolume[0].rvol, 3);
  assert.strictEqual(h.nearMa150.count, 1);
  assert.strictEqual(h.nearMa150.examples[0].symbol, 'AMZN');
  assert.deepStrictEqual(h.sectors, [{ symbol: 'XLK', change: -0.8, volume: 2e6, volRatio: 2 }]);
});
