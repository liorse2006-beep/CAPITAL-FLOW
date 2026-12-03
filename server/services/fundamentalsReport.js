// The fundamentals report behind the analysis page. It follows the
// "Ultimate Analysis" research protocol: a business line, a numbers card
// (three fiscal years, the latest quarter and the same quarter a year
// earlier), growth and cash quality, capital allocation, red flags and
// valuation in context. Opinions from that protocol (a verdict, moat,
// DCF scenarios, bull/bear cases) are deliberately left out: this page
// shows reported facts and arithmetic on them, never a recommendation.
//
// Every figure comes from a filing Finnhub relays from SEC (10-K / 10-Q),
// and each column carries the form, period end and accession number it
// came from. A figure the filing does not contain stays null so the page
// says "not found" instead of guessing.

// ── Reading a filing ──────────────────────────────────────────────────

// Finnhub prefixes concepts with their taxonomy ("us-gaap_Revenues"); the
// lookup ignores the prefix so a company's own extension never shadows the
// standard name.
function conceptValue(filing, section, names) {
  const items = (filing && filing.report && filing.report[section]) || [];
  for (const name of names) {
    const hit = items.find((item) => String(item.concept || '').replace(/^[^_]+_/, '') === name);
    if (hit && Number.isFinite(Number(hit.value))) return Number(hit.value);
  }
  return null;
}

const C = {
  revenue: [
    'Revenues',
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'RevenueFromContractWithCustomerIncludingAssessedTax',
    'SalesRevenueNet',
  ],
  grossProfit: ['GrossProfit'],
  costOfRevenue: ['CostOfRevenue', 'CostOfGoodsAndServicesSold'],
  operatingIncome: ['OperatingIncomeLoss'],
  netIncome: ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'],
  eps: ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted'],
  dilutedShares: ['WeightedAverageNumberOfDilutedSharesOutstanding'],
  interestExpense: ['InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt'],
  ocf: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'],
  capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
  sbc: ['ShareBasedCompensation', 'AllocatedShareBasedCompensationExpense'],
  buybacks: ['PaymentsForRepurchaseOfCommonStock'],
  dividends: ['PaymentsOfDividends', 'PaymentsOfDividendsCommonStock'],
  cash: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'],
  shortTermInvestments: [
    'MarketableSecuritiesCurrent',
    'ShortTermInvestments',
    'AvailableForSaleSecuritiesDebtSecuritiesCurrent',
    'MarketableSecuritiesAndEquitySecuritiesFVNI',
  ],
  receivables: ['AccountsReceivableNetCurrent'],
  inventory: ['InventoryNet'],
  currentAssets: ['AssetsCurrent'],
  currentLiabilities: ['LiabilitiesCurrent'],
  longTermDebtTotal: ['LongTermDebt'],
  longTermDebtNoncurrent: ['LongTermDebtNoncurrent'],
  longTermDebtCurrent: ['LongTermDebtCurrent', 'DebtCurrent'],
  shortTermBorrowings: ['ShortTermBorrowings'],
  commercialPaper: ['CommercialPaper'],
};

const FLOW_KEYS = [
  'revenue',
  'grossProfit',
  'costOfRevenue',
  'operatingIncome',
  'netIncome',
  'interestExpense',
  'ocf',
  'capex',
  'sbc',
  'buybacks',
  'dividends',
];

function dateOnly(value) {
  return value ? String(value).slice(0, 10) : null;
}

function sum(values) {
  const present = values.filter((value) => value != null);
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
}

// Balance-sheet values are a point in time, so they are read as filed.
function balanceSheet(filing) {
  const v = (key) => conceptValue(filing, 'bs', C[key]);
  const longTerm =
    v('longTermDebtTotal') != null
      ? v('longTermDebtTotal')
      : sum([v('longTermDebtNoncurrent'), v('longTermDebtCurrent')]);
  const debt = sum([longTerm, v('shortTermBorrowings'), v('commercialPaper')]);
  const liquid = sum([v('cash'), v('shortTermInvestments')]);
  const currentAssets = v('currentAssets');
  const currentLiabilities = v('currentLiabilities');
  const hasSheet = currentAssets != null || liquid != null;
  return {
    hasSheet,
    cash: liquid,
    debt: hasSheet ? debt || 0 : null,
    receivables: v('receivables'),
    inventory: v('inventory'),
    currentRatio: currentAssets != null && currentLiabilities ? currentAssets / currentLiabilities : null,
    quickRatio:
      currentLiabilities && liquid != null ? ((liquid || 0) + (v('receivables') || 0)) / currentLiabilities : null,
  };
}

function flows(filing) {
  const out = {};
  for (const key of FLOW_KEYS) {
    const section = ['ocf', 'capex', 'sbc', 'buybacks', 'dividends'].includes(key) ? 'cf' : 'ic';
    out[key] = conceptValue(filing, section, C[key]);
  }
  out.eps = conceptValue(filing, 'ic', C.eps);
  out.dilutedShares = conceptValue(filing, 'ic', C.dilutedShares);
  return out;
}

function subtract(a, b) {
  const out = {};
  for (const key of Object.keys(a)) out[key] = a[key] != null && b[key] != null ? a[key] - b[key] : null;
  return out;
}

// 10-Q filings report income and cash-flow lines from the start of the
// fiscal year. A quarter on its own is that figure minus the previous
// quarter's; the fourth quarter is the annual report minus the third.
// Share counts are averages, so they are not subtracted.
function quarterFlows(filing, previous) {
  const current = flows(filing);
  const cumulative = previous && dateOnly(previous.startDate) === dateOnly(filing.startDate);
  if (!cumulative) return current;
  const before = flows(previous);
  const quarter = subtract(current, before);
  quarter.dilutedShares = current.dilutedShares;
  return quarter;
}

function sourceOf(filing, extra = {}) {
  return {
    form: filing.form,
    periodEnd: dateOnly(filing.endDate),
    filed: dateOnly(filing.filedDate),
    accession: filing.accessNumber || null,
    ...extra,
  };
}

function withDerived(f, sheet) {
  const ratio = (a, b) => (a != null && b ? a / b : null);
  const gross =
    f.grossProfit != null
      ? f.grossProfit
      : f.revenue != null && f.costOfRevenue != null
        ? f.revenue - f.costOfRevenue
        : null;
  return {
    revenue: f.revenue,
    // Diluted EPS is computed from the same filing's net income and diluted
    // share count: some filings reach Finnhub with EPS rounded to a whole
    // dollar (Coca-Cola's 2.46 arrives as 2). The reported figure is only a
    // fallback when either input is missing.
    eps: f.netIncome != null && f.dilutedShares ? f.netIncome / f.dilutedShares : f.eps,
    grossMargin: ratio(gross, f.revenue),
    operatingMargin: ratio(f.operatingIncome, f.revenue),
    netMargin: ratio(f.netIncome, f.revenue),
    operatingIncome: f.operatingIncome,
    netIncome: f.netIncome,
    ocf: f.ocf,
    fcf: f.ocf != null && f.capex != null ? f.ocf - Math.abs(f.capex) : null,
    capex: f.capex,
    netDebt: sheet && sheet.hasSheet && sheet.debt != null && sheet.cash != null ? sheet.debt - sheet.cash : null,
    cash: sheet ? sheet.cash : null,
    interestExpense: f.interestExpense,
    interestCoverage: f.operatingIncome != null && f.interestExpense ? f.operatingIncome / f.interestExpense : null,
    currentRatio: sheet ? sheet.currentRatio : null,
    quickRatio: sheet ? sheet.quickRatio : null,
    receivables: sheet ? sheet.receivables : null,
    inventory: sheet ? sheet.inventory : null,
    dilutedShares: f.dilutedShares,
    sbc: f.sbc,
    buybacks: f.buybacks != null ? Math.abs(f.buybacks) : null,
    dividends: f.dividends != null ? Math.abs(f.dividends) : null,
  };
}

// Finnhub's own ROIC series is keyed by period end; match on the date.
function seriesValue(series, periodEnd) {
  if (!Array.isArray(series) || !periodEnd) return null;
  const hit = series.find((point) => dateOnly(point.period) === periodEnd);
  return hit && Number.isFinite(Number(hit.v)) ? Number(hit.v) : null;
}

// ── Periods ───────────────────────────────────────────────────────────

function byEndDesc(a, b) {
  return String(b.endDate).localeCompare(String(a.endDate));
}

function buildPeriods(annual, quarterly, metric) {
  const years = (annual || []).filter((f) => f.form && /^10-K/.test(f.form)).sort(byEndDesc);
  const quarters = (quarterly || []).filter((f) => f.form && /^10-Q/.test(f.form)).sort(byEndDesc);
  const series = (metric && metric.series) || {};

  const yearColumns = years
    .slice(0, 3)
    .reverse()
    .map((filing) => {
      const values = withDerived(flows(filing), balanceSheet(filing));
      values.roic = seriesValue(series.annual && series.annual.roic, dateOnly(filing.endDate));
      return { label: 'FY' + filing.year, fiscalYear: filing.year, source: sourceOf(filing), values };
    });

  function quarterColumn(fiscalYear, quarter) {
    if (quarter === 4) {
      const yearFiling = years.find((f) => f.year === fiscalYear);
      const q3 = quarters.find((f) => f.year === fiscalYear && f.quarter === 3);
      if (!yearFiling || !q3) return null;
      const fourth = subtract(flows(yearFiling), flows(q3));
      fourth.dilutedShares = flows(yearFiling).dilutedShares;
      const values = withDerived(fourth, balanceSheet(yearFiling));
      values.roic = seriesValue(series.quarterly && series.quarterly.roic, dateOnly(yearFiling.endDate));
      return {
        label: 'Q4 FY' + fiscalYear,
        fiscalYear,
        quarter: 4,
        source: sourceOf(yearFiling, { derived: 'annual minus nine months' }),
        values,
      };
    }
    const filing = quarters.find((f) => f.year === fiscalYear && f.quarter === quarter);
    if (!filing) return null;
    const previous = quarter > 1 ? quarters.find((f) => f.year === fiscalYear && f.quarter === quarter - 1) : null;
    if (quarter > 1 && !previous) return null;
    const values = withDerived(quarterFlows(filing, previous), balanceSheet(filing));
    values.roic = seriesValue(series.quarterly && series.quarterly.roic, dateOnly(filing.endDate));
    return {
      label: 'Q' + quarter + ' FY' + fiscalYear,
      fiscalYear,
      quarter,
      source: sourceOf(filing, quarter > 1 ? { derived: 'year to date minus previous quarter' } : {}),
      values,
    };
  }

  // The latest quarter is whichever filing ends last: a 10-Q, or the
  // fourth quarter carried by the newest 10-K.
  let latest = null;
  const newestQ = quarters[0];
  const newestK = years[0];
  if (newestK && (!newestQ || String(newestK.endDate) > String(newestQ.endDate))) {
    latest = quarterColumn(newestK.year, 4);
  }
  if (!latest && newestQ) latest = quarterColumn(newestQ.year, newestQ.quarter);
  const yearAgo = latest ? quarterColumn(latest.fiscalYear - 1, latest.quarter) : null;

  // A 10-Q sometimes reaches Finnhub without its balance sheet; Finnhub's
  // own quarterly ratio series (keyed by the same period end) fills in.
  for (const col of [latest, yearAgo]) {
    if (!col) continue;
    const end = col.source.periodEnd;
    if (col.values.currentRatio == null)
      col.values.currentRatio = seriesValue(series.quarterly && series.quarterly.currentRatio, end);
    if (col.values.quickRatio == null)
      col.values.quickRatio = seriesValue(series.quarterly && series.quarterly.quickRatio, end);
  }

  normalizeSplits([...yearColumns, latest, yearAgo].filter(Boolean));
  return { years: yearColumns, quarter: latest, quarterYearAgo: yearAgo };
}

// Filings are never restated for a later stock split, so per-share figures
// before a split are not comparable with those after it (a 10-for-1 split
// makes EPS look like it fell 90%). When the diluted share count jumps by a
// whole-number factor between two periods, earlier periods are put on the
// post-split basis, which is how the companies themselves restate them.
function normalizeSplits(columns) {
  const ordered = columns
    .filter((col) => col.values.dilutedShares > 0)
    .sort((a, b) => String(a.source.periodEnd).localeCompare(String(b.source.periodEnd)));
  for (let i = 1; i < ordered.length; i++) {
    const ratio = ordered[i].values.dilutedShares / ordered[i - 1].values.dilutedShares;
    const factor = ratio >= 1.8 ? Math.round(ratio) : ratio <= 0.55 ? 1 / Math.round(1 / ratio) : 1;
    if (factor === 1 || Math.abs(ratio - factor) / factor > 0.06) continue;
    for (let j = 0; j < i; j++) {
      const v = ordered[j].values;
      v.dilutedShares *= factor;
      if (v.eps != null) v.eps /= factor;
      ordered[j].source.splitAdjusted = (ordered[j].source.splitAdjusted || 1) * factor;
    }
  }
}

// ── Checks built from the numbers ─────────────────────────────────────

function growth(a, b) {
  return a != null && b != null && b !== 0 ? (a - b) / Math.abs(b) : null;
}

function trend(first, last, higherIsBetter = true) {
  if (first == null || last == null) return null;
  const change = growth(last, first);
  if (change == null || Math.abs(change) < 0.02) return 'flat';
  const up = last > first;
  return up === higherIsBetter ? 'better' : 'worse';
}

const ROW_KEYS = [
  ['revenue', true],
  ['eps', true],
  ['grossMargin', true],
  ['operatingMargin', true],
  ['netMargin', true],
  ['ocf', true],
  ['fcf', true],
  ['roic', true],
  ['netDebt', false],
  ['interestCoverage', true],
  ['currentRatio', true],
  ['quickRatio', true],
  ['dilutedShares', false],
  ['sbc', false],
];

function buildRows(periods) {
  const { years, quarter, quarterYearAgo } = periods;
  return ROW_KEYS.map(([key, higherIsBetter]) => {
    const yearValues = years.map((col) => col.values[key] ?? null);
    return {
      key,
      years: yearValues,
      quarter: quarter ? (quarter.values[key] ?? null) : null,
      quarterYearAgo: quarterYearAgo ? (quarterYearAgo.values[key] ?? null) : null,
      trend: trend(yearValues[0], yearValues[yearValues.length - 1], higherIsBetter),
    };
  });
}

function buildGrowthQuality(periods) {
  const y = periods.years.map((col) => col.values);
  const last = y[y.length - 1] || {};
  const prev = y[y.length - 2] || {};
  const first = y[y.length - 3] || {};
  const q = periods.quarter ? periods.quarter.values : {};
  const qa = periods.quarterYearAgo ? periods.quarterYearAgo.values : {};

  const revenueGrowthLast = growth(last.revenue, prev.revenue);
  const revenueGrowthPrev = growth(prev.revenue, first.revenue);
  const operatingGrowthLast = growth(last.operatingIncome, prev.operatingIncome);
  const burn = last.fcf != null && last.fcf < 0 ? -last.fcf : null;

  return {
    revenueGrowthLast,
    revenueGrowthPrev,
    quarterRevenueGrowth: growth(q.revenue, qa.revenue),
    operatingGrowthLast,
    cashToProfit: last.ocf != null && last.netIncome ? last.ocf / last.netIncome : null,
    cashToProfit3Y:
      sum(y.map((v) => v.ocf)) != null && sum(y.map((v) => v.netIncome))
        ? sum(y.map((v) => v.ocf)) / sum(y.map((v) => v.netIncome))
        : null,
    receivablesGrowth: growth(last.receivables, prev.receivables),
    inventoryGrowth: growth(last.inventory, prev.inventory),
    runwayYears: burn && last.cash != null ? last.cash / burn : null,
    fcfPositive: last.fcf != null ? last.fcf >= 0 : null,
  };
}

function buildCapital(periods, insider, now = Date.now()) {
  const y = periods.years.map((col) => col.values);
  const last = y[y.length - 1] || {};
  const base = {
    shares: y.map((v) => v.dilutedShares ?? null),
    sharesChange: growth(last.dilutedShares, y[0] && y[0].dilutedShares),
    buybacks: last.buybacks ?? null,
    dividends: last.dividends ?? null,
    fcf: last.fcf ?? null,
  };
  // null (the source did not answer) must not read as "no insider trades".
  if (!Array.isArray(insider)) return { ...base, insider: null };
  const since = new Date(now - 183 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const recent = (insider || []).filter(
    (t) => t && t.transactionDate >= since && !t.isDerivative && Number(t.change) && Number(t.transactionPrice)
  );
  const total = (code) =>
    recent
      .filter((t) => t.transactionCode === code)
      .reduce((acc, t) => acc + Math.abs(Number(t.change)) * Number(t.transactionPrice), 0);
  const people = (code) => new Set(recent.filter((t) => t.transactionCode === code).map((t) => t.name)).size;
  return {
    ...base,
    insider: { since, sellValue: total('S'), sellers: people('S'), buyValue: total('P'), buyers: people('P') },
  };
}

// Six of the protocol's red flags can be read straight from the numbers.
// `found` is null when the data needed to answer is missing.
function buildRedFlags(periods, growthQuality) {
  const y = periods.years.map((col) => col.values);
  const has = (key) => y.length === 3 && y.every((v) => v[key] != null);
  const flags = [];

  flags.push({
    key: 'marginsFalling',
    found:
      has('revenue') && has('operatingMargin')
        ? y[2].revenue > y[0].revenue &&
          y[1].operatingMargin < y[0].operatingMargin &&
          y[2].operatingMargin < y[1].operatingMargin
        : null,
  });
  const roic = y.map((v) => v.roic);
  flags.push({
    key: 'roicWeak',
    // Finnhub reports ROIC as a fraction (0.12 = 12%).
    found: roic.every((v) => v != null) ? roic[2] < 0.1 || (roic[1] < roic[0] && roic[2] < roic[1]) : null,
    value: roic[2] ?? null,
  });
  flags.push({
    key: 'cashBelowProfit',
    found: has('ocf') && has('netIncome') ? y.every((v) => v.netIncome > 0 && v.ocf < v.netIncome * 0.8) : null,
  });
  const last = y[y.length - 1] || {};
  flags.push({
    key: 'interestAboveOperating',
    found:
      last.operatingIncome == null
        ? null
        : last.interestExpense == null
          ? false
          : last.interestExpense > last.operatingIncome,
  });
  flags.push({
    key: 'sharesRising',
    found: has('dilutedShares')
      ? y[1].dilutedShares > y[0].dilutedShares && y[2].dilutedShares > y[1].dilutedShares
      : null,
  });
  flags.push({
    key: 'shortRunway',
    found:
      growthQuality.fcfPositive == null ? null : growthQuality.runwayYears != null && growthQuality.runwayYears < 2,
    value: growthQuality.runwayYears,
  });
  return flags;
}

function median(values) {
  const list = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

function positive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function buildValuation(metric, peerMetrics) {
  const m = (metric && metric.metric) || {};
  const peHistory = ((metric && metric.series && metric.series.annual && metric.series.annual.pe) || [])
    .slice(0, 5)
    .map((point) => positive(point.v))
    .filter((v) => v != null);
  const peers = (peerMetrics || []).filter((p) => p && p.metric);
  const peerValue = (key) => median(peers.map((p) => positive(p.metric[key])));
  return {
    pe: positive(m.peTTM),
    peFiveYearAverage: peHistory.length ? peHistory.reduce((a, b) => a + b, 0) / peHistory.length : null,
    peYears: peHistory.length,
    pePeers: peerValue('peTTM'),
    evEbitda: positive(m.evEbitdaTTM),
    evEbitdaPeers: peerValue('evEbitdaTTM'),
    evSales: positive(m.evRevenueTTM),
    evSalesPeers: peerValue('evRevenueTTM'),
    revenueGrowth: Number.isFinite(Number(m.revenueGrowthTTMYoy)) ? Number(m.revenueGrowthTTMYoy) : null,
    peers: peers.map((p) => p.symbol),
  };
}

function firstSentence(text) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;
  const match = clean.match(/^(.+?[a-z0-9)]\.)\s+[A-Z]/);
  return (match ? match[1] : clean).slice(0, 320);
}

function buildReport({ annual, quarterly, metric, peerMetrics, insider, profile, summary, now }) {
  const periods = buildPeriods(annual, quarterly, metric);
  const growthQuality = buildGrowthQuality(periods);
  return {
    business: {
      description: firstSentence(summary && summary.longBusinessSummary),
      sector: (summary && summary.sector) || null,
      industry: (summary && summary.industry) || (profile && profile.finnhubIndustry) || null,
      website: (profile && profile.weburl) || (summary && summary.website) || null,
    },
    periods: {
      years: periods.years.map(({ label, source }) => ({ label, source })),
      quarter: periods.quarter ? { label: periods.quarter.label, source: periods.quarter.source } : null,
      quarterYearAgo: periods.quarterYearAgo
        ? { label: periods.quarterYearAgo.label, source: periods.quarterYearAgo.source }
        : null,
    },
    rows: buildRows(periods),
    growth: growthQuality,
    capital: buildCapital(periods, insider, now),
    redFlags: buildRedFlags(periods, growthQuality),
    valuation: buildValuation(metric, peerMetrics),
  };
}

// ── Fetching ──────────────────────────────────────────────────────────

// Filings change a few times a year and peers' ratios daily at most. Only
// small, finished values are cached for a day: the built report per symbol
// and three ratios per peer. Raw filings (hundreds of KB each) are never
// kept, so the cache stays small on a 512 MB instance.
const { createTTLCache } = require('../utils/ttlCache');
const DAY_MS = 24 * 60 * 60 * 1000;
const reportCache = createTTLCache(DAY_MS, { maxEntries: 300 });
const peerCache = createTTLCache(DAY_MS, { maxEntries: 600 });
const MAX_PEERS = 5;
// Finnhub's free plan rejects bursts, so a lookup's dozen calls go two at a
// time, and a rejected call is tried twice more after growing pauses.
const CONCURRENCY = 2;
const RETRY_DELAYS_MS = [1200, 2500];

function limiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || !queue.length) return;
    active++;
    const { task, resolve, reject } = queue.shift();
    task()
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };
  return (task) =>
    new Promise((resolve, reject) => {
      queue.push({ task, resolve, reject });
      next();
    });
}

// Each input is fetched on its own: one failing source leaves only its part
// of the page empty and marks the answer as incomplete, never the whole page.
// An incomplete report is not cached, so a retry reaches the sources again.
async function loadFundamentalsReport(symbol, { finnhub, yahoo, now, force = false } = {}) {
  const hit = force ? null : reportCache.get(symbol);
  if (hit) return hit;
  finnhub = finnhub || require('./finnhub');
  yahoo = yahoo || require('./yahoo');
  const failed = [];
  const attempt = (name, load) =>
    load().catch(() => {
      failed.push(name);
      return null;
    });
  const s = encodeURIComponent(symbol);
  const limit = limiter(CONCURRENCY);
  const json = (path) =>
    limit(() =>
      RETRY_DELAYS_MS.reduce(
        (prior, delay) =>
          prior.catch(() => new Promise((r) => setTimeout(r, delay)).then(() => finnhub.fetchFinnhubJson(path))),
        finnhub.fetchFinnhubJson(path)
      )
    );

  const [annual, quarterly, metric, peers, insider, profile, summary] = await Promise.all([
    attempt('annual', () => json('stock/financials-reported?symbol=' + s + '&freq=annual')),
    attempt('quarterly', () => json('stock/financials-reported?symbol=' + s + '&freq=quarterly')),
    attempt('metric', () => json('stock/metric?symbol=' + s + '&metric=all')),
    attempt('peers', () => json('stock/peers?symbol=' + s)),
    attempt('insider', () => json('stock/insider-transactions?symbol=' + s)),
    attempt('profile', () => json('stock/profile2?symbol=' + s)),
    attempt('summary', () =>
      yahoo.quoteSummary(symbol, { modules: ['assetProfile'] }).then((r) => {
        const p = (r && r.assetProfile) || {};
        return {
          longBusinessSummary: p.longBusinessSummary,
          sector: p.sector,
          industry: p.industry,
          website: p.website,
        };
      })
    ),
  ]);

  const peerSymbols = [
    ...new Set((Array.isArray(peers) ? peers : []).filter((p) => /^[A-Z][A-Z0-9.-]{1,9}$/.test(p) && p !== symbol)),
  ].slice(0, MAX_PEERS);
  const peerMetrics = await Promise.all(
    peerSymbols.map((peer) => {
      const known = peerCache.get(peer);
      if (known) return known;
      return attempt('peer:' + peer, () =>
        json('stock/metric?symbol=' + encodeURIComponent(peer) + '&metric=all').then((m) => {
          const k = (m && m.metric) || {};
          const slim = {
            symbol: peer,
            metric: { peTTM: k.peTTM, evEbitdaTTM: k.evEbitdaTTM, evRevenueTTM: k.evRevenueTTM },
          };
          peerCache.set(peer, slim);
          return slim;
        })
      );
    })
  );

  const result = {
    report: buildReport({
      annual: annual && annual.data,
      quarterly: quarterly && quarterly.data,
      metric,
      peerMetrics,
      insider: insider && insider.data,
      profile,
      summary,
      now,
    }),
    failed,
    hasFilings: !!(annual && Array.isArray(annual.data) && annual.data.length),
  };
  if (!failed.length) reportCache.set(symbol, result);
  return result;
}

// The six symbols on the page's quick-pick buttons are prepared in the
// background shortly after start and refreshed twice a day, so the most
// clicked lookups open at once instead of after ~10 s of filings.
const QUICK_PICKS = ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'META'];
const WARM_START_DELAY_MS = 4 * 60 * 1000;
const WARM_EVERY_MS = 12 * 60 * 60 * 1000;

async function warmReports(symbols = QUICK_PICKS) {
  let ready = 0;
  for (const symbol of symbols) {
    try {
      const r = await loadFundamentalsReport(symbol, { force: true });
      if (!r.failed.length) ready++;
    } catch {
      // A failed warm-up just leaves that symbol to load on demand.
    }
  }
  return ready;
}

function startReportWarmer() {
  const run = () =>
    warmReports()
      .then((ready) => console.log('[fundamentals-warm] ' + ready + '/' + QUICK_PICKS.length + ' reports ready'))
      .catch(() => {});
  const first = setTimeout(run, WARM_START_DELAY_MS);
  const every = setInterval(run, WARM_EVERY_MS);
  first.unref?.();
  every.unref?.();
}

module.exports = {
  loadFundamentalsReport,
  warmReports,
  startReportWarmer,
  QUICK_PICKS,
  buildReport,
  buildPeriods,
  conceptValue,
  quarterFlows,
  firstSentence,
  median,
};
