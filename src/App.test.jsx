import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import App from './App';
import { AuthProvider, useAuth } from './context/AuthContext';

// Keep this routing test focused on App's route selection. The real landing
// page mounts canvas/effects and several nested React roots; loading that
// marketing surface here makes the assertion depend on animation/effect
// scheduling and can race the test runner on a slower CI worker.
vi.mock('./pages/LandingPage?landing-preview-v2', () => ({
  default: function MockLandingPage() {
    return <h1>Capital Flow landing</h1>;
  },
}));

// App.jsx owns URL-driven page routing (page derived from location.pathname,
// setPage() navigates) — this was converted from plain state to
// react-router this session and has no coverage anywhere else. Rendered
// logged-out (no vs_token in localStorage) so AuthContext resolves
// synchronously with no network call, keeping these true unit-ish tests
// instead of a full integration suite.
function renderAt(path) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </AuthProvider>
  );
}

// jsdom doesn't implement matchMedia — useInstallPrompt (behind InstallPrompt,
// mounted unconditionally in App.jsx) reads it on mount to detect standalone
// PWA mode.
window.matchMedia =
  window.matchMedia ||
  function () {
    return { matches: false, addListener: () => {}, removeListener: () => {} };
  };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function LiveAccessHarness() {
  const { login } = useAuth();
  return (
    <>
      <button onClick={() => login('local-test-token', { id: 81, tier: 'elite', is_premium: 1 })}>Test sign in</button>
      <button onClick={() => login('local-test-token', { id: 81, tier: 'premium', is_premium: 1 })}>
        Test downgrade
      </button>
      <button onClick={() => login('other-local-test-token', { id: 82, tier: 'elite', is_premium: 1 })}>
        Test other account
      </button>
    </>
  );
}

function CheckoutRepeatHarness() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => {
        localStorage.setItem('vs_pending_tier', 'elite');
        navigate('/?status=success');
      }}
    >
      Simulate second checkout
    </button>
  );
}

describe('App routing', () => {
  it('opens scheduling from account center even when the destination scanner has no mounted schedule control', async () => {
    vi.stubGlobal(
      'EventSource',
      class {
        close() {}
        addEventListener() {}
      }
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/auth/refresh') return { ok: false, status: 401 };
        if (url === '/api/account/summary')
          return {
            ok: true,
            json: async () => ({
              user: { id: 81, email: 'owner@test.local', tier: 'elite', is_verified: 1 },
              plan: { tier: 'elite', access: 'Full access' },
              usage: { quota: {} },
              security: {},
            }),
          };
        if (url === '/api/scheduled-scans') return { ok: true, json: async () => ({ schedules: [] }) };
        if (url === '/api/watchlist') return { ok: true, json: async () => [] };
        if (url === '/api/stream-ticket')
          return { ok: true, json: async () => ({ ticket: 'local-test-ticket', expiresIn: 600 }) };
        return { ok: true, json: async () => ({ notifications: [], symbols: [], levels: [], tier: 'elite' }) };
      })
    );
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/watchlist']}>
          <LiveAccessHarness />
          <App />
        </MemoryRouter>
      </AuthProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Test sign in' }));
    fireEvent.click(await screen.findByRole('button', { name: 'פתיחת תפריט החשבון' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'תזמונים והתראות' }));
    fireEvent.click(await screen.findByRole('button', { name: 'תזמון סריקות' }));
    expect(await screen.findByRole('dialog', { name: 'תזמון סריקה' })).toBeInTheDocument();
    expect(screen.getByText('תזמון סריקת נפח חריג')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Account center' })).not.toBeInTheDocument();
  });

  it('does not keep the previous account notification detail visible after account switching', async () => {
    const streams = [];
    vi.stubGlobal(
      'EventSource',
      class {
        constructor() {
          streams.push(this);
        }
        close() {}
        addEventListener() {}
      }
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/auth/refresh') return { ok: false, status: 401 };
        if (url === '/api/notifications/7')
          return {
            ok: true,
            json: async () => ({
              id: 7,
              scanType: 'capitalFlow',
              createdAt: Math.floor(Date.now() / 1000),
              dataStatus: 'partial',
              results: [{ symbol: 'PRIVATEFIX', price: 12 }],
            }),
          };
        if (url === '/api/stream-ticket')
          return { ok: true, json: async () => ({ ticket: 'local-test-ticket', expiresIn: 600 }) };
        return { ok: true, json: async () => ({ notifications: [], symbols: [], levels: [], tier: 'elite' }) };
      })
    );
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/scanner?notif=srv-7']}>
          <LiveAccessHarness />
          <App />
        </MemoryRouter>
      </AuthProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Test sign in' }));
    expect(await screen.findByRole('dialog', { name: 'נפח חריג — תוצאות' })).toBeInTheDocument();
    expect(screen.getByText('PRIVATEFIX')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Test other account' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'נפח חריג — תוצאות' })).not.toBeInTheDocument());
    expect(screen.queryByText('PRIVATEFIX')).not.toBeInTheDocument();
    await waitFor(() => expect(streams).toHaveLength(2));
  });

  it('starts live alerts after asynchronous login and closes them after access ends', async () => {
    const streams = [];
    vi.stubGlobal(
      'EventSource',
      class {
        constructor(url) {
          this.url = url;
          this.close = vi.fn();
          this.addEventListener = vi.fn();
          streams.push(this);
        }
      }
    );
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/auth/refresh') return { ok: false, status: 401 };
      if (url === '/api/stream-ticket') {
        return { ok: true, json: async () => ({ ticket: 'local-test-ticket', expiresIn: 600 }) };
      }
      return { ok: true, json: async () => ({ notifications: [], symbols: [], levels: [], tier: 'premium' }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/watchlist']}>
          <LiveAccessHarness />
          <App />
        </MemoryRouter>
      </AuthProvider>
    );
    expect(streams).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Test sign in' }));
    await waitFor(() => expect(streams).toHaveLength(1));
    expect(streams[0].url).toBe('/api/stream?ticket=local-test-ticket');
    fireEvent.click(screen.getByRole('button', { name: 'Test downgrade' }));
    await waitFor(() => expect(streams[0].close).toHaveBeenCalled());
  });

  it('renders the public landing page at the root path for a logged-out visitor', async () => {
    // "/" is the marketing page for guests (see App.jsx's isGuestLanding) —
    // only an authenticated user lands on the scanner at "/". LandingPage is
    // lazy-loaded, so its first render in this file resolves asynchronously;
    // the module mock above keeps this route assertion independent of the
    // landing page's visual effects.
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('renders the watchlist page at /watchlist', () => {
    renderAt('/watchlist');
    // WatchlistPage's empty state for a logged-out visitor
    expect(screen.getAllByText(/רשימת מעקב/i).length).toBeGreaterThan(0);
  });

  it('shows a real missing-page state instead of silently redirecting to the scanner', async () => {
    renderAt('/this-route-does-not-exist');
    expect(await screen.findByRole('heading', { name: 'העמוד לא נמצא' })).toBeInTheDocument();
    expect(screen.queryByText('סריקה מלאה')).not.toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    expect(screen.getByRole('link', { name: 'חזרה לעמוד הבית' })).toHaveAttribute('href', '/');
  });

  it('highlights the active tab in the topbar to match the current route', () => {
    const { container } = renderAt('/watchlist');
    const watchlistTab = container.querySelector('.nav-tabs .nav-tab:nth-child(5)');
    expect(watchlistTab.textContent).toMatch(/רשימת מעקב/);
    expect(watchlistTab.className).toMatch(/active/);
  });

  it('keeps Capital Flow inside the app when navigating from another app route', async () => {
    renderAt('/watchlist');

    const topNav = () => within(document.querySelector('.nav-tabs')).getByRole('button', { name: 'נפח חריג' });
    fireEvent.click(topNav());

    await waitFor(() => expect(screen.getByText('סריקה מלאה')).toBeInTheDocument());
    expect(topNav().className).toMatch(/active/);
    expect(within(document.querySelector('.bottom-nav')).getByRole('button', { name: 'נפח חריג' }).className).toMatch(
      /active/
    );
  });

  it('processes a second checkout success in the same mounted App instance', async () => {
    localStorage.setItem('vs_pending_tier', 'premium');
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/?status=success']}>
          <CheckoutRepeatHarness />
          <App />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => expect(localStorage.getItem('vs_pending_tier')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Simulate second checkout' }));
    await waitFor(() => expect(localStorage.getItem('vs_pending_tier')).toBeNull());
  });

  it('clears a stale tier handoff and gives feedback after a failed checkout callback', async () => {
    localStorage.setItem('vs_pending_tier', 'elite');
    renderAt('/?status=error');

    await waitFor(() => expect(localStorage.getItem('vs_pending_tier')).toBeNull());
    expect(screen.getByText('התשלום לא הושלם. אפשר לנסות שוב.')).toBeInTheDocument();
  });
});
