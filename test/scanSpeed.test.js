// Scan speed: the work a scan no longer does on the customer's time.
// - A volume scan fetches no sparkline chart and no Finnhub metric per match
//   (nothing displays them) and reads the sector from the daily snapshot.
// - An MA scan after the background warm-up answers from memory, with no
//   chart request at all.
require('./helpers/testEnv');
const { test, before } = require('node:test');
const assert = require('node:assert');

const db = require('../server/db');
const quoteCache = require('../server/services/quoteCache');
const finnhub = require('../server/services/finnhub');
const yahoo = require('../server/services/yahoo');
const store = require('../server/stocks/store');
const { scanTickers } = require('../server/services/scanner');
const { scanMA, warmCloses } = require('../server/services/maScanner');

before(async () => {
  await db.ready;
});

function quote(symbol, extra = {}) {
  return {
    symbol,
    shortName: symbol,
    regularMarketPrice: 100,
    regularMarketVolume: 5_000_000,
    averageDailyVolume10Day: 2_000_000,
    marketCap: 5_000_000_000,
    ...extra,
  };
}

test('a volume scan match costs no sparkline chart or Finnhub metric, and takes its sector from the snapshot', async (t) => {
  const symbol = 'SPEEDSNAP';
  t.mock.method(quoteCache, 'getQuotes', async () => new Map([[symbol, quote(symbol, { quoteProvider: 'FMP' })]]));
  const chart = t.mock.method(yahoo, 'chart', async () => ({ quotes: [] }));
  const metric = t.mock.method(finnhub, 'fetchFinnhubMetric', async () => null);
  const summary = t.mock.method(yahoo, 'quoteSummary', async () => ({ assetProfile: { sector: 'Wrong' } }));
  t.mock.method(store, 'getSnapshots', async () => new Map([[symbol, { sector: 'Healthcare' }]]));

  const result = await scanTickers([symbol], { minVolumeRatio: 1.5, minMarketCap: 1 });

  assert.strictEqual(result.results.length, 1);
  assert.strictEqual(result.results[0].sector, 'Healthcare');
  assert.strictEqual(chart.mock.callCount(), 0, 'no sparkline chart');
  assert.strictEqual(metric.mock.callCount(), 0, 'no per-match Finnhub metric');
  assert.strictEqual(summary.mock.callCount(), 0, 'the snapshot already had the sector');
});

test('a symbol missing from the snapshot still gets its sector from Yahoo', async (t) => {
  const symbol = 'SPEEDNEW';
  t.mock.method(quoteCache, 'getQuotes', async () => new Map([[symbol, quote(symbol, { quoteProvider: 'FMP' })]]));
  t.mock.method(yahoo, 'chart', async () => ({ quotes: [] }));
  t.mock.method(store, 'getSnapshots', async () => new Map());
  t.mock.method(yahoo, 'quoteSummary', async () => ({ assetProfile: { sector: 'Energy' } }));

  const result = await scanTickers([symbol], { minVolumeRatio: 1.5, minMarketCap: 1 });

  assert.strictEqual(result.results[0].sector, 'Energy');
});

test('after the warm-up an MA scan answers from memory, with no chart request', async (t) => {
  const symbols = ['WARMA', 'WARMB'];
  // 200 daily closes at 100, so SMA 9/20/50/150 all equal 100.
  const quotes = Array.from({ length: 200 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)), close: 100 }));
  const chart = t.mock.method(yahoo, 'chart', async () => ({ quotes }));

  const warm = await warmCloses(symbols, { intervals: ['1d'] });
  assert.strictEqual(warm.fetched, 2);
  assert.strictEqual(chart.mock.callCount(), 2);

  t.mock.method(
    quoteCache,
    'getQuotes',
    async () => new Map(symbols.map((s) => [s, quote(s, { regularMarketPrice: 101 })]))
  );
  for (const ma of [9, 20, 50, 150]) {
    const result = await scanMA(symbols, { ma, distance: 2, interval: '1d' });
    assert.strictEqual(result.results.length, 2, 'SMA' + ma + ' found both symbols');
  }
  assert.strictEqual(chart.mock.callCount(), 2, 'one warm-up fetch per symbol served every MA');

  const again = await warmCloses(symbols, { intervals: ['1d'] });
  assert.strictEqual(again.fetched, 0, 'fresh entries are not fetched again');
});
