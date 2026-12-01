import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider } from '../../context/AuthContext';
import FundamentalsPage from './FundamentalsPage';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

// Rendered logged-out (no vs_token in localStorage), same reasoning as
// App.test.jsx: AuthContext resolves synchronously with no network call.
function renderPage(props = {}) {
  return render(
    <AuthProvider>
      <FundamentalsPage onUpgrade={vi.fn()} onSignIn={vi.fn()} {...props} />
    </AuthProvider>
  );
}

describe('FundamentalsPage', () => {
  it('gates the lookup behind sign-in for a logged-out visitor, never showing the search UI', () => {
    renderPage();
    // The guest gate explains the feature without rendering a fake data result.
    expect(screen.getByText(/הכנסות, רווחיות, תזרים, חוב ונורות אדומות מתוך הדוחות הרשמיים/i)).toBeInTheDocument();
    expect(screen.queryByText('AAPL')).not.toBeInTheDocument();
    expect(screen.queryByText(/live read/i)).not.toBeInTheDocument();
    expect(screen.queryByText('בדיקת מניה')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/סימול מניה/)).not.toBeInTheDocument();
  });

  it('the sign-in prompt calls onSignIn, not onUpgrade, for a logged-out visitor', async () => {
    const user = userEvent.setup();
    const onSignIn = vi.fn();
    const onUpgrade = vi.fn();
    renderPage({ onSignIn, onUpgrade });
    await user.click(screen.getByRole('button', { name: /התחברות/i }));
    expect(onSignIn).toHaveBeenCalled();
    expect(onUpgrade).not.toHaveBeenCalled();
  });
});

describe('FundamentalsPage — Premium user with a lookup result', () => {
  const src = (end) => ({ form: '10-K', periodEnd: end, filed: end, accession: 'x' });
  const FAKE_RESULT = {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    price: 190.5,
    change: 0.8,
    hasFilings: true,
    unverified: { report: false },
    report: {
      business: {
        description: 'Apple designs smartphones and computers.',
        sector: 'Technology',
        industry: 'Consumer Electronics',
      },
      periods: {
        years: [
          { label: 'FY2023', source: src('2023-09-30') },
          { label: 'FY2024', source: src('2024-09-28') },
          { label: 'FY2025', source: src('2025-09-27') },
        ],
        quarter: { label: 'Q4 FY2025', source: { ...src('2025-09-27'), derived: 'annual minus nine months' } },
        quarterYearAgo: { label: 'Q4 FY2024', source: src('2024-09-28') },
      },
      rows: [
        { key: 'revenue', years: [300e9, 350e9, 400e9], quarter: 110e9, quarterYearAgo: 95e9, trend: 'better' },
        { key: 'eps', years: [5, 6, 7], quarter: 2, quarterYearAgo: 1.7, trend: 'better' },
        { key: 'grossMargin', years: [0.4, 0.42, 0.45], quarter: 0.46, quarterYearAgo: 0.44, trend: 'better' },
        { key: 'operatingMargin', years: [0.3, 0.29, 0.28], quarter: 0.3, quarterYearAgo: 0.29, trend: 'worse' },
        { key: 'netMargin', years: [0.25, 0.25, 0.25], quarter: 0.26, quarterYearAgo: 0.25, trend: 'flat' },
        { key: 'ocf', years: [100e9, 110e9, 120e9], quarter: 30e9, quarterYearAgo: 28e9, trend: 'better' },
        { key: 'fcf', years: [90e9, 100e9, 110e9], quarter: 27e9, quarterYearAgo: 25e9, trend: 'better' },
        { key: 'roic', years: [0.5, 0.55, 0.6], quarter: null, quarterYearAgo: null, trend: 'better' },
        { key: 'netDebt', years: [-10e9, -20e9, -30e9], quarter: null, quarterYearAgo: null, trend: 'better' },
        { key: 'interestCoverage', years: [30, 40, 50], quarter: null, quarterYearAgo: null, trend: 'better' },
        { key: 'currentRatio', years: [1.1, 1.0, 0.9], quarter: null, quarterYearAgo: null, trend: 'worse' },
        { key: 'quickRatio', years: [0.9, 0.8, 0.7], quarter: null, quarterYearAgo: null, trend: 'worse' },
        { key: 'dilutedShares', years: [16e9, 15.5e9, 15e9], quarter: 14.9e9, quarterYearAgo: 15.4e9, trend: 'better' },
        { key: 'sbc', years: [10e9, 11e9, 12e9], quarter: 3e9, quarterYearAgo: 2.8e9, trend: 'worse' },
      ],
      growth: {
        revenueGrowthLast: 0.14,
        revenueGrowthPrev: 0.17,
        operatingGrowthLast: 0.1,
        cashToProfit: 1.2,
        fcfPositive: true,
      },
      capital: {
        shares: [16e9, 15.5e9, 15e9],
        sharesChange: -0.06,
        buybacks: 90e9,
        dividends: 15e9,
        fcf: 110e9,
        insider: { since: '2025-06-01', sellValue: 5e6, sellers: 2, buyValue: 0, buyers: 0 },
      },
      redFlags: [
        { key: 'marginsFalling', found: true },
        { key: 'roicWeak', found: false },
        { key: 'cashBelowProfit', found: null },
      ],
      valuation: {
        pe: 31.2,
        peFiveYearAverage: 28,
        peYears: 5,
        pePeers: 25,
        evEbitda: 22,
        evEbitdaPeers: 18,
        evSales: 8,
        evSalesPeers: 5,
        peers: ['MSFT', 'GOOGL'],
      },
    },
  };

  function renderPremiumPage(result = FAKE_RESULT, responseMeta = {}) {
    localStorage.setItem('vs_token', 'fake-token');
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/api/auth/me')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ user: { id: 1, email: 'p@test.local', tier: 'premium', is_premium: true } }),
        });
      }
      if (String(url).includes('/api/auth/refresh')) {
        return Promise.resolve({ ok: false, status: 401 });
      }
      if (String(url).includes('/api/fundamentals')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ result, ...responseMeta }),
        });
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    });
    const utils = render(
      <AuthProvider>
        <FundamentalsPage onUpgrade={vi.fn()} onSignIn={vi.fn()} />
      </AuthProvider>
    );
    return { ...utils, fetchMock };
  }

  async function lookup(user) {
    await screen.findByPlaceholderText(/סימול מניה/);
    await user.type(screen.getByPlaceholderText(/סימול מניה/), 'AAPL');
    await user.click(screen.getByText('בדיקת מניה'));
    await screen.findByText('Apple Inc.');
  }

  it('shows the report sections in the protocol order, with no metric picker', async () => {
    const user = userEvent.setup();
    renderPremiumPage();
    await lookup(user);

    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual([
      'העסק',
      'כרטיס מספרים',
      'איכות הצמיחה והמזומן',
      'הקצאת הון',
      'נורות אדומות',
      'הערכת שווי בהקשר',
    ]);
    expect(screen.queryByText('בחירת מדדים')).not.toBeInTheDocument();
    // Removed swing-trading metrics are gone from the page.
    expect(screen.queryByText('מניות סחירות')).not.toBeInTheDocument();
    expect(screen.queryByText('שורט')).not.toBeInTheDocument();
  });

  it('fills the numbers card with three years, the quarter and its source', async () => {
    const user = userEvent.setup();
    renderPremiumPage();
    await lookup(user);

    expect(screen.getByText('$400.00B')).toBeInTheDocument();
    expect(screen.getByText('45.0%')).toBeInTheDocument();
    expect(screen.getAllByText('לא נמצא').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/10-K · עד 2025-09-27/).length).toBeGreaterThan(0);
    expect(screen.getByText(/נתוני רבעון מחושבים מההפרש/)).toBeInTheDocument();
  });

  it('answers each red flag with yes, no or not found', async () => {
    const user = userEvent.setup();
    renderPremiumPage();
    await lookup(user);

    const flagRow = (text) => screen.getByText(text).closest('tr');
    expect(flagRow(/השוליים התפעוליים יורדים/)).toHaveTextContent('כן');
    expect(flagRow(/או יורדת שנתיים ברציפות/)).toHaveTextContent('לא');
    expect(flagRow(/תזרים שוטף מתחת/)).toHaveTextContent('לא נמצא');
  });

  it('asks to try again when a source failed to answer', async () => {
    const user = userEvent.setup();
    renderPremiumPage({ ...FAKE_RESULT, unverified: { report: true } });
    await lookup(user);

    expect(screen.getByText(/חלק מהמקורות לא ענו כרגע/)).toBeInTheDocument();
  });

  it('warns visibly when a result used stale or incomplete market data', async () => {
    const user = userEvent.setup();
    renderPremiumPage(FAKE_RESULT, {
      dataStatus: 'partial',
      quoteDataStatus: 'stale',
      dataAsOf: '2026-09-01T09:55:00.000Z',
    });

    await screen.findByPlaceholderText(/סימול מניה/);
    await user.type(screen.getByPlaceholderText(/סימול מניה/), 'AAPL');
    await user.click(screen.getByText('בדיקת מניה'));

    expect(await screen.findByRole('status')).toHaveTextContent(/חלק מהנתונים לא אומתו\./i);
    expect(screen.getByRole('status')).toHaveTextContent(/המחיר המוצג אינו עדכני\. אפשר לבדוק שוב בעוד כמה דקות\./i);
  });

  it('a successful lookup adds a Recent chip, and clicking it re-runs the lookup for that ticker', async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderPremiumPage();

    await screen.findByPlaceholderText(/סימול מניה/);
    await user.type(screen.getByPlaceholderText(/סימול מניה/), 'AAPL');
    await user.click(screen.getByText('בדיקת מניה'));
    await screen.findByText('Apple Inc.');

    const chip = screen.getByRole('button', { name: 'AAPL' });
    expect(chip).toBeInTheDocument();

    fetchMock.mockClear();
    await user.click(chip);

    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/fundamentals?symbol=AAPL'), expect.anything());
  });

  it('removes a recent ticker from the visible list and local preference', async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderPremiumPage();

    await screen.findByPlaceholderText(/סימול מניה/);
    await user.type(screen.getByPlaceholderText(/סימול מניה/), 'AAPL');
    await user.click(screen.getByText('בדיקת מניה'));
    await screen.findByText('Apple Inc.');

    fetchMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'הסרת AAPL מהחיפושים האחרונים' }));
    expect(screen.queryByRole('button', { name: 'AAPL' })).not.toBeInTheDocument();
    expect(localStorage.getItem('vs_fund_recent:1')).not.toContain('AAPL');
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/api/fundamentals'), expect.anything());
  });
});

describe("FundamentalsPage — free-tier access mirrors the server's trial gate", () => {
  function renderAsUser(meUser) {
    localStorage.setItem('vs_token', 'fake-token');
    vi.spyOn(global, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/api/auth/me')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: meUser }) });
      }
      if (String(url).includes('/api/auth/refresh')) {
        return Promise.resolve({ ok: false, status: 401 });
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    });
    return render(
      <AuthProvider>
        <FundamentalsPage onUpgrade={vi.fn()} onSignIn={vi.fn()} />
      </AuthProvider>
    );
  }

  it('shows the real search UI for a free account still inside its 7-day trial (elite_access true)', async () => {
    renderAsUser({ id: 2, email: 'trial@test.local', tier: 'free', is_premium: false, elite_access: true });
    expect(await screen.findByPlaceholderText(/סימול מניה/)).toBeInTheDocument();
    expect(screen.queryByText(/swing decision/i)).not.toBeInTheDocument();
  });

  it('still shows the upsell for a free account whose trial has ended (elite_access false)', async () => {
    renderAsUser({ id: 3, email: 'expired@test.local', tier: 'free', is_premium: false, elite_access: false });
    expect(
      await screen.findByText(/הכנסות, רווחיות, תזרים, חוב ונורות אדומות מתוך הדוחות הרשמיים/i)
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/סימול מניה/)).not.toBeInTheDocument();
  });
});
