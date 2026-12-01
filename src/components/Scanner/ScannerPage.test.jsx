import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScannerPage from './ScannerPage';

function baseProps(overrides = {}) {
  return {
    scanning: false,
    progress: null,
    liveResults: [],
    error: null,
    setError: vi.fn(),
    startScan: vi.fn(),
    isPremium: false,
    isElite: false,
    setShowUpgradeModal: vi.fn(),
    results: null,
    setResults: vi.fn(),
    setScanTime: vi.fn(),
    scanMode: 'sectors',
    setScanMode: vi.fn(),
    selectedSectors: [],
    setSelectedSectors: vi.fn(),
    toggleSector: vi.fn(),
    minRatio: '1.5',
    setMinRatio: vi.fn(),
    minCap: '1',
    setMinCap: vi.fn(),
    minVol: '',
    setMinVol: vi.fn(),
    minPrice: '',
    setMinPrice: vi.fn(),
    maxPrice: '',
    setMaxPrice: vi.fn(),
    showPresetPanel: false,
    setShowPresetPanel: vi.fn(),
    presetName: '',
    setPresetName: vi.fn(),
    savePreset: vi.fn(),
    presets: [],
    loadPreset: vi.fn(),
    deletePreset: vi.fn(),
    marketClosed: false,
    scanTime: null,
    sorted: [],
    sortField: 'volumeRatio',
    sortDir: 'desc',
    handleSort: vi.fn(),
    handleSortDoubleClick: vi.fn(),
    alertLevels: {},
    promptCreateAlert: vi.fn(),
    isInWatchlist: vi.fn(() => false),
    toggleWatchlistTicker: vi.fn(),
    openChart: vi.fn(),
    scanMeta: null,
    maxFreeSectors: 2,
    maxPremiumSectors: 5,
    sectorLimit: () => 2,
    ...overrides,
  };
}

describe('ScannerPage sector limit', () => {
  // "By Sector" now opens SectorPickerModal (showSectorModal is internal
  // component state, not a prop) rather than expanding an inline grid —
  // every case here has to click into the modal first, same as a real user.
  async function openSectorModal(user, props) {
    render(<ScannerPage {...baseProps(props)} />);
    await user.click(screen.getByText('לפי סקטור').closest('button'));
  }

  it('shows the free-tier sector hint and limit', async () => {
    const user = userEvent.setup();
    await openSectorModal(user, { isPremium: false, isElite: false, sectorLimit: () => 2 });
    expect(screen.getByText(/במסלול החינמי ניתן לבחור עד 2 סקטורים/)).toBeInTheDocument();
  });

  it('shows the premium-tier sector hint and limit', async () => {
    const user = userEvent.setup();
    await openSectorModal(user, { isPremium: true, isElite: false, maxPremiumSectors: 5, sectorLimit: () => 5 });
    expect(screen.getByText(/ב־Premium ניתן לבחור עד 5 סקטורים/)).toBeInTheDocument();
  });

  it('shows no sector-count hint for elite (unlimited) users', async () => {
    const user = userEvent.setup();
    await openSectorModal(user, { isPremium: true, isElite: true, sectorLimit: () => Infinity });
    expect(screen.queryByText(/עד 5 סקטורים/i)).not.toBeInTheDocument();
  });

  it('shows the "N/limit sectors selected" badge once the limit is reached', async () => {
    const user = userEvent.setup();
    await openSectorModal(user, {
      isPremium: false,
      isElite: false,
      selectedSectors: ['Technology', 'Financials'],
      sectorLimit: () => 2,
    });
    expect(screen.getByText('2/2 סקטורים נבחרו')).toBeInTheDocument();
  });

  it('calls toggleSector with the sector name when a sector card is clicked', async () => {
    const user = userEvent.setup();
    const toggleSector = vi.fn();
    await openSectorModal(user, { toggleSector });
    // Scope to the sector-grid card specifically — the logged-out demo preview
    // also renders a "Technology" sector chip, so an unscoped text query is
    // ambiguous. The card's name lives in .sector-card-name.
    await user.click(screen.getByText('טכנולוגיה', { selector: '.sector-card-name' }).closest('button'));
    expect(toggleSector).toHaveBeenCalledWith('Technology');
  });

  it('Done closes the modal and returns to the main screen', async () => {
    const user = userEvent.setup();
    await openSectorModal(user, {});
    expect(screen.getByRole('dialog', { name: /בחירת סקטורים/i })).toBeInTheDocument();
    await user.click(screen.getByText(/^סיום/));
    expect(screen.queryByRole('dialog', { name: /בחירת סקטורים/i })).not.toBeInTheDocument();
  });
});

describe('ScannerPage universe selector', () => {
  it('renders the four scan mode cards', () => {
    render(<ScannerPage {...baseProps({ scanMode: null })} />);
    expect(screen.getByText('סריקה מלאה')).toBeInTheDocument();
    expect(screen.getByText('S&P 500')).toBeInTheDocument();
    expect(screen.getByText('NASDAQ 100')).toBeInTheDocument();
    expect(screen.getByText('לפי סקטור')).toBeInTheDocument();
  });

  it('switches to sector mode and clears selected sectors when "By Sector" is clicked', async () => {
    const user = userEvent.setup();
    const setScanMode = vi.fn();
    const setSelectedSectors = vi.fn();
    render(<ScannerPage {...baseProps({ scanMode: null, setScanMode, setSelectedSectors })} />);
    await user.click(screen.getByText('לפי סקטור').closest('button'));
    expect(setScanMode).toHaveBeenCalledWith('sectors');
  });
});

const mockRow = {
  symbol: 'AAPL',
  name: 'Apple Inc.',
  price: 190.12,
  change: 1.23,
  volumeRatio: 3,
  marketCap: 3e12,
  sector: 'Technology',
};

describe('ScannerPage optional browser storage', () => {
  it('still opens the scanner when the browser blocks reading local storage', () => {
    const blockedRead = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage is blocked', 'SecurityError');
    });
    try {
      render(<ScannerPage {...baseProps({ scanMode: null })} />);
      expect(screen.getByText('סריקה מלאה')).toBeInTheDocument();
    } finally {
      blockedRead.mockRestore();
    }
  });

  it('dismisses the result-action hint even when the browser cannot save the preference', async () => {
    const blockedWrite = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is full', 'QuotaExceededError');
    });
    try {
      const user = userEvent.setup();
      render(<ScannerPage {...baseProps({ results: [mockRow], sorted: [mockRow] })} />);
      await user.click(screen.getByRole('button', { name: /סגירה/i }));
      expect(screen.queryByRole('button', { name: /סגירה/i })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'תוצאה אחת' })).toBeInTheDocument();
    } finally {
      blockedWrite.mockRestore();
    }
  });
});

describe('ScannerPage restored-last-scan label', () => {
  it('does not label a failed request time as the observation time of unavailable data', () => {
    render(
      <ScannerPage
        {...baseProps({
          results: [],
          sorted: [],
          scanTime: new Date().toISOString(),
          scanDataStatus: 'unavailable',
          scanDataAsOf: null,
        })}
      />
    );
    expect(screen.queryByText(/Data as of|Data from .* minutes/)).not.toBeInTheDocument();
    expect(screen.getByText('נתוני השוק אינם זמינים כרגע. אפשר לנסות שוב בעוד כמה דקות.')).toBeInTheDocument();
  });
  // A plain page refresh auto-restores the customer's last scan (see
  // App.jsx's /api/last-results effect) instead of a blank screen — without
  // a label, that data looks like it appeared from nowhere.
  it('labels results restored on load as the last scan, not a fresh one', () => {
    render(
      <ScannerPage
        {...baseProps({
          results: [mockRow],
          sorted: [mockRow],
          scanTime: new Date().toISOString(),
          restoredFromLastScan: true,
        })}
      />
    );
    expect(screen.getByText(/הסריקה האחרונה: .* — לסריקה עדכנית יש להתחיל סריקה חדשה/)).toBeInTheDocument();
  });

  it('does not show the restored label after an actual scan', () => {
    render(
      <ScannerPage
        {...baseProps({
          results: [mockRow],
          sorted: [mockRow],
          scanTime: new Date().toISOString(),
          restoredFromLastScan: false,
        })}
      />
    );
    expect(screen.queryByText(/לסריקה עדכנית יש להתחיל סריקה חדשה/)).not.toBeInTheDocument();
  });
});

describe('ScannerPage Radar placement', () => {
  it('does not show the Radar on the scanner screen', () => {
    render(
      <ScannerPage
        {...baseProps({
          results: [mockRow],
          sorted: [mockRow],
          scanTime: new Date().toISOString(),
        })}
      />
    );

    expect(screen.queryByRole('heading', { name: /רדאר/i })).not.toBeInTheDocument();
  });
});

describe('ScannerPage mobile result surface', () => {
  it('keeps desktop data and actions that fit while removing unavailable assistant actions', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    try {
      const { container } = render(
        <ScannerPage
          {...baseProps({
            isPremium: true,
            isElite: true,
            results: [mockRow],
            sorted: [mockRow],
            scanTime: new Date().toISOString(),
          })}
        />
      );

      expect(screen.getAllByText('שווי שוק')[0]).toBeInTheDocument();
      expect(screen.queryByText('נפח ממוצע')).not.toBeInTheDocument();
      expect(screen.queryByText('נפח נוכחי')).not.toBeInTheDocument();
      const tvLinks = container.querySelectorAll('a.chart-open-btn');
      expect(tvLinks.length).toBeGreaterThan(0);
      expect(tvLinks[0].getAttribute('href')).toBe(
        'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(mockRow.symbol)
      );
      expect(screen.getAllByText('סקטור')[0]).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /read market news/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /ask the assistant/i })).not.toBeInTheDocument();

      const mobileResults = container.querySelector('.scanner-result-list');
      expect(mobileResults).toBeTruthy();
      expect(mobileResults.querySelector('.mobile-card-top')).toBeTruthy();
      expect(mobileResults.querySelector('.mobile-card-identity')).toBeTruthy();
      expect(mobileResults.querySelector('.mobile-card-actions')).toBeTruthy();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('renders every result instead of truncating the list at 50 rows', () => {
    const manyRows = Array.from({ length: 51 }, (_, index) => ({
      ...mockRow,
      symbol: `T${String(index).padStart(2, '0')}`,
    }));

    render(
      <ScannerPage
        {...baseProps({
          results: manyRows,
          sorted: manyRows,
          scanTime: new Date().toISOString(),
        })}
      />
    );

    expect(screen.getByRole('heading', { name: '51 תוצאות' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /load .* more/i })).not.toBeInTheDocument();
  });
});

describe('ScannerPage result table integrity', () => {
  it('labels retained rows with their own observation time on desktop and mobile', () => {
    const quoteAsOf = '2026-11-03T18:12:33Z';
    const prior = { ...mockRow, previousMatch: true, quoteAsOf };
    render(<ScannerPage {...baseProps({ results: [prior], sorted: [prior], scanDataStatus: 'partial' })} />);
    const labels = screen.getAllByText('התאמה מסריקה קודמת');
    expect(labels).toHaveLength(2);
    labels.forEach((label) => expect(label.querySelector('time')).toHaveAttribute('datetime', quoteAsOf));
    const alertButtons = screen.getAllByTitle('יש לרענן את ההתאמה לפני הגדרת התראה');
    expect(alertButtons).toHaveLength(2);
    alertButtons.forEach((button) => expect(button).toBeDisabled());
  });

  it('does not describe an incomplete empty scan as a verified no-match', () => {
    render(
      <ScannerPage
        {...baseProps({
          results: [],
          sorted: [],
          scanTime: new Date().toISOString(),
          scanDataStatus: 'partial',
        })}
      />
    );

    expect(screen.getByText(/לא נמצאו תוצאות מתאימות בנתונים הזמינים\. אפשר לנסות שוב בהמשך\./i)).toBeInTheDocument();
    expect(screen.queryByText('לא נמצאו מניות שמתאימות למסננים שלך.')).not.toBeInTheDocument();
  });

  it('keeps the action rail inside the table and explains delayed data plainly', () => {
    render(
      <ScannerPage
        {...baseProps({
          results: [mockRow],
          sorted: [mockRow],
          scanTime: new Date().toISOString(),
          scanDataStatus: 'partial',
        })}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      'הנתונים עשויים להיות מעוכבים או חלקיים. יש לבדוק אותם באופן עצמאי.'
    );

    const table = screen.getByRole('table');
    expect(table.querySelector('th.result-actions-col')).toBeTruthy();
    expect(table.querySelector('tbody td.result-row-actions .result-row-actions-inner')).toBeTruthy();
  });
});
