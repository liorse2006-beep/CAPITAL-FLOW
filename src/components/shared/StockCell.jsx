import React from 'react';
import { shortCompanyName } from '../../utils/format';

// The "stock" cell every results table shares: logo, the symbol, and the
// recognizable company name under it, so the tables never need a separate
// name column. `note` fills the name slot when there is no quote.
export default function StockCell({ symbol, name, loading = false, note = '' }) {
  return (
    <div className="stock-cell">
      <img
        className="ticker-logo"
        src={'https://assets.parqet.com/logos/symbol/' + symbol + '?format=svg&size=32'}
        alt=""
        width={18}
        height={18}
        onError={(e) => {
          e.target.style.display = 'none';
        }}
      />
      <div className="stock-cell-text">
        <span className="stock-cell-symbol" dir="ltr">
          {symbol}
        </span>
        {name ? (
          <span className="stock-cell-name" title={name}>
            {shortCompanyName(name)}
          </span>
        ) : loading ? (
          <span className="skel skel-text" />
        ) : (
          note && <span className="stock-cell-name">{note}</span>
        )}
      </div>
    </div>
  );
}
