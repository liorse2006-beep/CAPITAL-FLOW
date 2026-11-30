import React, { useEffect, useState } from 'react';
import { formatChange, formatPrice, formatRatio } from '../../utils/format';

// Opening-state highlights: what happened at the last close, shown the moment
// a screen opens so it never starts as an empty form. Data comes from the
// daily snapshot (/api/highlights) and never uses a scan from the quota.
let highlightsPromise = null;

export function loadHighlights() {
  if (!highlightsPromise) {
    highlightsPromise = fetch('/api/highlights')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return highlightsPromise;
}

export function useHighlights() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let alive = true;
    loadHighlights().then((value) => {
      if (alive) setData(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return data;
}

export function sessionLabel(session) {
  if (!session) return '';
  const [y, m, d] = session.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
}

function cleanName(name) {
  return String(name || '').replace(/,?\s+(Inc\.?|Corporation|Corp\.?|plc|Ltd\.?|N\.V\.|Co\.)$/i, '');
}

function StockCard({ stock, metric }) {
  const direction = stock.changePct > 0 ? 'up' : stock.changePct < 0 ? 'down' : 'flat';
  return (
    <a
      className={'mh-card is-' + direction}
      href={'/stocks/' + stock.symbol.toLowerCase().replace(/\./g, '-')}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="mh-card-top">
        <b dir="ltr">{stock.symbol}</b>
        <span className="mh-card-metric">{metric}</span>
      </span>
      <span className="mh-card-name">{cleanName(stock.name)}</span>
      <span className="mh-card-bottom">
        <bdi dir="ltr" className="mh-card-price">
          {formatPrice(stock.price)}
        </bdi>
        <bdi dir="ltr" className="mh-card-change">
          {formatChange(stock.changePct)}
        </bdi>
      </span>
    </a>
  );
}

export function VolumeHighlights({ onScan }) {
  const data = useHighlights();
  if (!data || !data.topVolume || !data.topVolume.length) return null;
  return (
    <section className="mh" aria-label="הנפח החריג בסגירה האחרונה">
      <header className="mh-head">
        <div>
          <span className="mh-kicker">בסגירה האחרונה · {sessionLabel(data.session)}</span>
          <h3>המניות עם הנפח החריג ביותר</h3>
        </div>
        {onScan && (
          <button type="button" className="mh-cta" onClick={onScan}>
            לסריקה מלאה עכשיו ←
          </button>
        )}
      </header>
      <div className="mh-grid">
        {data.topVolume.map((stock) => (
          <StockCard
            key={stock.symbol}
            stock={stock}
            metric={
              <>
                נפח <bdi dir="ltr">{formatRatio(stock.rvol, 1)}</bdi> מהרגיל
              </>
            }
          />
        ))}
      </div>
    </section>
  );
}

export function MaHighlights() {
  const data = useHighlights();
  if (!data || !data.nearMa150 || !data.nearMa150.count) return null;
  return (
    <section className="mh" aria-label="מניות ליד ממוצע 150">
      <header className="mh-head">
        <div>
          <span className="mh-kicker">בסגירה האחרונה · {sessionLabel(data.session)}</span>
          <h3>
            <bdi dir="ltr">{data.nearMa150.count}</bdi> מניות נסחרות במרחק של עד 2% מממוצע 150 יום
          </h3>
        </div>
      </header>
      <div className="mh-grid">
        {data.nearMa150.examples.map((stock) => (
          <StockCard
            key={stock.symbol}
            stock={stock}
            metric={
              <>
                <bdi dir="ltr">{formatChange(stock.distance)}</bdi> מהממוצע
              </>
            }
          />
        ))}
      </div>
    </section>
  );
}

const QUICK_PICKS = [
  ['NVDA', 'אנבידיה'],
  ['AAPL', 'אפל'],
  ['MSFT', 'מיקרוסופט'],
  ['TSLA', 'טסלה'],
  ['AMZN', 'אמזון'],
  ['META', 'מטא'],
];

export function QuickPicks({ onPick }) {
  return (
    <div className="mh-picks" role="group" aria-label="בדיקה מהירה">
      <span className="mh-picks-label">בדיקה מהירה:</span>
      {QUICK_PICKS.map(([symbol, name]) => (
        <button key={symbol} type="button" className="mh-pick" onClick={() => onPick(symbol)}>
          <b dir="ltr">{symbol}</b>
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}
