import React from 'react';
import { formatRatio, formatSignedPercent, formatChange } from '../../utils/format';
import { sectorName } from '../../utils/marketCopy';

// Sector heat map: one calm tile per sector or industry ETF. Each tile shows
// only the Hebrew name, the fund symbol and the day's change; the tint deepens
// smoothly with the size of the move. Tiles are packed densely so the grid is
// always a full rectangle, and the highest-volume funds get larger tiles.
const MAX_TINT_MOVE = 4; // a 4% move reaches the deepest tint

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function tileTint(change) {
  if (change === null) return 'rgba(113, 113, 122, 0.10)';
  const strength = Math.min(Math.abs(change), MAX_TINT_MOVE) / MAX_TINT_MOVE;
  const alpha = (0.07 + strength * 0.33).toFixed(3);
  return change >= 0 ? `rgba(34, 197, 94, ${alpha})` : `rgba(239, 68, 68, ${alpha})`;
}

function tileSize(index) {
  if (index === 0) return 'sector-tile--xl';
  if (index <= 2) return 'sector-tile--wide';
  return '';
}

export default function SectorHeatmap(props) {
  const flowData = props.flowData || [];
  const etfMap = props.etfMap || {};
  const onSectorClick = props.onSectorClick || function () {};
  const dataStatus = props.dataStatus || 'complete';

  const cells = flowData
    .map(function (d) {
      const info = etfMap[d.symbol] || {};
      return {
        symbol: d.symbol,
        name: sectorName(info.name || d.sector) || d.symbol,
        change: finite(d.change),
        volume: finite(d.volume),
        volRatio: finite(d.volRatio),
        lastSession: !!d.lastSession,
      };
    })
    .sort(function (a, b) {
      return (b.volume ?? -1) - (a.volume ?? -1);
    });

  if (!cells.length) {
    return <div className="sector-map sector-map--empty">אין נתוני סקטורים — יש להריץ סריקה כדי למלא את המפה</div>;
  }

  const showingLastSession = cells.some((c) => c.lastSession);
  const changes = cells.map((c) => c.change).filter((c) => c !== null);
  const rising = changes.filter((c) => c > 0).length;
  const falling = changes.filter((c) => c < 0).length;
  const average = changes.length ? changes.reduce((sum, c) => sum + c, 0) / changes.length : null;

  return (
    <section className="sector-map" aria-label="מפת הסקטורים">
      <header className="sector-map-head">
        <div className="sector-map-title">
          <h3>מפת הסקטורים</h3>
          <span>{cells.length} סקטורים · גודל המשבצת לפי נפח</span>
        </div>
        <div className="sector-map-summary">
          <span className="sector-map-count up">▲ {rising} עולים</span>
          <span className="sector-map-count down">▼ {falling} יורדים</span>
          {average !== null && (
            <span className="sector-map-avg">
              ממוצע{' '}
              <bdi dir="ltr" className={average >= 0 ? 'up' : 'down'}>
                {formatChange(average, 2)}
              </bdi>
            </span>
          )}
        </div>
      </header>

      {dataStatus !== 'complete' && (
        <div
          className={'sector-map-notice ' + (dataStatus === 'unavailable' ? 'is-error' : 'is-warning')}
          role="status"
        >
          {dataStatus === 'unavailable'
            ? 'נתוני הסקטורים אינם זמינים כרגע. אפשר לנסות שוב מאוחר יותר.'
            : 'נתוני הסקטורים חלקיים — חלק מהערכים לא אומתו.'}
        </div>
      )}
      {showingLastSession && <div className="sector-map-notice">מוצגים נתוני יום המסחר האחרון הזמין</div>}

      <div className="sector-map-grid">
        {cells.map(function (cell, index) {
          const direction = cell.change === null ? 'flat' : cell.change >= 0 ? 'up' : 'down';
          return (
            <button
              type="button"
              key={cell.symbol}
              className={'sector-tile sector-heatmap-cell ' + tileSize(index) + ' is-' + direction}
              style={{ background: tileTint(cell.change) }}
              onClick={() => onSectorClick(cell)}
              aria-label={cell.name + ' ' + (cell.change === null ? '' : formatSignedPercent(cell.change, 2))}
            >
              <span className="sector-tile-top">
                <span className="sector-tile-name">{cell.name}</span>
                <span className="sector-tile-symbol" dir="ltr">
                  {cell.symbol}
                </span>
              </span>
              <span className="sector-tile-bottom">
                <bdi dir="ltr" className="sector-tile-change">
                  {cell.change === null ? '—' : formatChange(cell.change, 2)}
                </bdi>
                {cell.volRatio !== null && cell.volRatio >= 1.5 && (
                  <span className="sector-tile-badge">
                    נפח <bdi dir="ltr">{formatRatio(cell.volRatio, 1)}</bdi>
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
