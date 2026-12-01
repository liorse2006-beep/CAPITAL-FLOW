// server/services/fundamentalsReport.js — the "Ultimate Analysis" report
// built from SEC filings. These cover the arithmetic that is easy to get
// wrong: quarters from year-to-date filings, the fourth quarter, stock
// splits, balance-sheet lines and the red flags.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildReport, firstSentence, median } = require('../server/services/fundamentalsReport');

function f(form, year, quarter, start, end, ic = {}, cf = {}, bs = {}) {
  const lines = (obj) => Object.entries(obj).map(([concept, value]) => ({ concept: 'us-gaap_' + concept, value }));
  return {
    form,
    year,
    quarter,
    startDate: start + ' 00:00:00',
    endDate: end + ' 00:00:00',
    filedDate: end + ' 00:00:00',
    accessNumber: form + '-' + year + '-' + quarter,
    report: { ic: lines(ic), cf: lines(cf), bs: lines(bs) },
  };
}

const annual = [
  f(
    '10-K',
    2024,
    0,
    '2023-01-01',
    '2023-12-31',
    {
      Revenues: 100,
      OperatingIncomeLoss: 30,
      NetIncomeLoss: 20,
      EarningsPerShareDiluted: 10,
      WeightedAverageNumberOfDilutedSharesOutstanding: 2,
    },
    { NetCashProvidedByUsedInOperatingActivities: 25, PaymentsToAcquirePropertyPlantAndEquipment: 5 },
    { AssetsCurrent: 50, LiabilitiesCurrent: 25, CashAndCashEquivalentsAtCarryingValue: 10, LongTermDebt: 30 }
  ),
  f(
    '10-K',
    2025,
    0,
    '2024-01-01',
    '2024-12-31',
    {
      Revenues: 120,
      OperatingIncomeLoss: 33,
      NetIncomeLoss: 24,
      EarningsPerShareDiluted: 1.2,
      WeightedAverageNumberOfDilutedSharesOutstanding: 20,
    },
    { NetCashProvidedByUsedInOperatingActivities: 30, PaymentsToAcquirePropertyPlantAndEquipment: 6 },
    {
      AssetsCurrent: 60,
      LiabilitiesCurrent: 30,
      CashAndCashEquivalentsAtCarryingValue: 12,
      MarketableSecuritiesAndEquitySecuritiesFVNI: 8,
      LongTermDebt: 25,
    }
  ),
  f(
    '10-K',
    2026,
    0,
    '2025-01-01',
    '2025-12-31',
    {
      Revenues: 150,
      OperatingIncomeLoss: 36,
      NetIncomeLoss: 30,
      EarningsPerShareDiluted: 1.5,
      WeightedAverageNumberOfDilutedSharesOutstanding: 20,
    },
    { NetCashProvidedByUsedInOperatingActivities: 35, PaymentsToAcquirePropertyPlantAndEquipment: 5 },
    { AssetsCurrent: 70, LiabilitiesCurrent: 35, CashAndCashEquivalentsAtCarryingValue: 20, LongTermDebt: 20 }
  ),
];

// Year-to-date 10-Qs for fiscal 2026 and 2027.
const quarterly = [
  f('10-Q', 2026, 1, '2025-01-01', '2025-03-31', { Revenues: 30 }, { NetCashProvidedByUsedInOperatingActivities: 7 }),
  f('10-Q', 2026, 2, '2025-01-01', '2025-06-30', { Revenues: 65 }, { NetCashProvidedByUsedInOperatingActivities: 15 }),
  f('10-Q', 2026, 3, '2025-01-01', '2025-09-30', { Revenues: 105 }, { NetCashProvidedByUsedInOperatingActivities: 25 }),
  f('10-Q', 2027, 1, '2026-01-01', '2026-03-31', { Revenues: 40 }, { NetCashProvidedByUsedInOperatingActivities: 9 }),
  f('10-Q', 2027, 2, '2026-01-01', '2026-06-30', { Revenues: 85 }, { NetCashProvidedByUsedInOperatingActivities: 20 }),
];

const row = (report, key) => report.rows.find((r) => r.key === key);

test('the numbers card holds three fiscal years, oldest first, each with its filing', () => {
  const report = buildReport({ annual, quarterly });
  assert.deepEqual(row(report, 'revenue').years, [100, 120, 150]);
  assert.deepEqual(
    report.periods.years.map((y) => y.label),
    ['FY2024', 'FY2025', 'FY2026']
  );
  assert.equal(report.periods.years[2].source.form, '10-K');
  assert.equal(report.periods.years[2].source.periodEnd, '2025-12-31');
});

test('a quarter is its year-to-date filing minus the previous quarter', () => {
  const report = buildReport({ annual, quarterly });
  assert.equal(report.periods.quarter.label, 'Q2 FY2027');
  assert.equal(row(report, 'revenue').quarter, 45, '85 year to date minus 40 in Q1');
  assert.equal(row(report, 'revenue').quarterYearAgo, 35, '65 minus 30, the same quarter a year earlier');
  assert.equal(row(report, 'ocf').quarter, 11);
});

test('the fourth quarter is the annual report minus the first nine months', () => {
  const report = buildReport({ annual, quarterly: quarterly.slice(0, 3) });
  assert.equal(report.periods.quarter.label, 'Q4 FY2026');
  assert.equal(row(report, 'revenue').quarter, 45, '150 for the year minus 105 for nine months');
});

test('per-share figures before a stock split are put on the post-split basis', () => {
  const report = buildReport({ annual, quarterly });
  assert.deepEqual(row(report, 'eps').years, [1, 1.2, 1.5], 'a 10-for-1 split: EPS 10 becomes 1');
  assert.deepEqual(row(report, 'dilutedShares').years, [20, 20, 20]);
  assert.equal(report.periods.years[0].source.splitAdjusted, 10);
});

test('cash includes marketable securities, and net debt and ratios come from the balance sheet', () => {
  const report = buildReport({ annual, quarterly });
  assert.deepEqual(row(report, 'netDebt').years, [20, 5, 0]);
  assert.deepEqual(row(report, 'currentRatio').years, [2, 2, 2]);
  assert.deepEqual(row(report, 'fcf').years, [20, 24, 30]);
});

test('missing data stays null instead of becoming a number', () => {
  const report = buildReport({ annual, quarterly });
  assert.equal(row(report, 'netDebt').quarter, null, 'the 10-Q carried no balance sheet');
  assert.equal(row(report, 'roic').years[0], null, 'no ROIC series was supplied');
  assert.equal(report.redFlags.find((x) => x.key === 'roicWeak').found, null);
});

test('red flags read straight from the numbers', () => {
  const report = buildReport({ annual, quarterly });
  const flag = (key) => report.redFlags.find((x) => x.key === key).found;
  // Revenue 100 → 150 while operating margin falls 30% → 27.5% → 24%.
  assert.equal(flag('marginsFalling'), true);
  assert.equal(flag('cashBelowProfit'), false);
  assert.equal(flag('sharesRising'), false);
  assert.equal(flag('shortRunway'), false, 'free cash flow is positive');
});

test('valuation compares the multiple with its own history and the median peer', () => {
  const metric = { metric: { peTTM: 30, evEbitdaTTM: 20 }, series: { annual: { pe: [{ v: 20 }, { v: 40 }] } } };
  const peers = [
    { symbol: 'A', metric: { peTTM: 10 } },
    { symbol: 'B', metric: { peTTM: 20 } },
    { symbol: 'C', metric: { peTTM: -5 } },
  ];
  const v = buildReport({ annual, quarterly, metric, peerMetrics: peers }).valuation;
  assert.equal(v.pe, 30);
  assert.equal(v.peFiveYearAverage, 30);
  assert.equal(v.pePeers, 15, 'a negative multiple is not a comparable peer');
  assert.deepEqual(v.peers, ['A', 'B', 'C']);
});

test('the business line is the first sentence of the company description', () => {
  assert.equal(firstSentence('Apple Inc. designs phones. It sells services.'), 'Apple Inc. designs phones.');
  assert.equal(firstSentence(''), null);
  assert.equal(median([3, 1, 2]), 2);
});

test('diluted EPS is computed from net income and diluted shares, not a rounded reported figure', () => {
  const rounded = annual.map((filing) => ({
    ...filing,
    report: {
      ...filing.report,
      ic: filing.report.ic.map((line) =>
        line.concept === 'us-gaap_EarningsPerShareDiluted' ? { ...line, value: Math.round(line.value) } : line
      ),
    },
  }));
  const report = buildReport({ annual: rounded, quarterly });
  assert.deepEqual(row(report, 'eps').years, [1, 1.2, 1.5], 'not the rounded 10 / 1 / 2 the filing carried');
});
