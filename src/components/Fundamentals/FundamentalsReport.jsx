import React from 'react';

// Renders the report from /api/fundamentals in the order of the "Ultimate
// Analysis" protocol: business, numbers card, growth and cash quality,
// capital allocation, red flags, valuation. Only facts and arithmetic on
// reported filings; anything missing says "לא נמצא" rather than vanishing.

const NOT_FOUND = 'לא נמצא';

function isNum(v) {
  return v != null && Number.isFinite(Number(v));
}

function fmtMoney(v) {
  if (!isNum(v)) return NOT_FOUND;
  const n = Number(v);
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a >= 1e12) return sign + '$' + (a / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(1) + 'M';
  return sign + '$' + a.toFixed(0);
}
function fmtCount(v) {
  if (!isNum(v)) return NOT_FOUND;
  const n = Number(v);
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  return n.toFixed(0);
}
function fmtPct(v, digits = 1) {
  return isNum(v) ? (Number(v) * 100).toFixed(digits) + '%' : NOT_FOUND;
}
function fmtSignedPct(v) {
  if (!isNum(v)) return NOT_FOUND;
  const n = Number(v) * 100;
  return (n >= 0 ? '+' : '') + n.toFixed(0) + '%';
}
function fmtRatio(v, suffix = '') {
  return isNum(v) ? Number(v).toFixed(2) + suffix : NOT_FOUND;
}
function fmtEps(v) {
  return isNum(v) ? '$' + Number(v).toFixed(2) : NOT_FOUND;
}

const ROWS = {
  revenue: { label: 'הכנסות', fmt: fmtMoney },
  eps: { label: 'רווח למניה בדילול (EPS)', fmt: fmtEps },
  grossMargin: { label: 'שולי רווח גולמי', fmt: fmtPct },
  operatingMargin: { label: 'שולי רווח תפעולי', fmt: fmtPct },
  netMargin: { label: 'שולי רווח נקי', fmt: fmtPct },
  ocf: { label: 'תזרים מפעילות שוטפת', fmt: fmtMoney },
  fcf: { label: 'תזרים חופשי (FCF)', fmt: fmtMoney },
  roic: { label: 'תשואה על ההון המושקע (ROIC)', fmt: fmtPct },
  netDebt: { label: 'חוב נטו (שלילי = יותר מזומן מחוב)', fmt: fmtMoney },
  interestCoverage: { label: 'כיסוי ריבית (רווח תפעולי ÷ ריבית)', fmt: (v) => fmtRatio(v, 'x') },
  currentRatio: { label: 'יחס שוטף', fmt: (v) => fmtRatio(v) },
  quickRatio: { label: 'יחס מהיר', fmt: (v) => fmtRatio(v) },
  dilutedShares: { label: 'מספר מניות (בדילול מלא)', fmt: fmtCount },
  sbc: { label: 'תגמול מבוסס מניות (SBC)', fmt: fmtMoney },
};

const TREND = {
  better: { mark: '▲', text: 'משתפר', cls: 'is-better' },
  worse: { mark: '▼', text: 'נחלש', cls: 'is-worse' },
  flat: { mark: '–', text: 'יציב', cls: 'is-flat' },
};

function Section({ title, children, note }) {
  return (
    <section className="fr-section">
      <h3 className="fr-title">{title}</h3>
      {children}
      {note && <p className="fr-note">{note}</p>}
    </section>
  );
}

function Findings({ items }) {
  return (
    <dl className="fr-findings">
      {items.map(([label, value]) => (
        <div className="fr-finding" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function sourceText(source) {
  if (!source) return NOT_FOUND;
  return source.form + ' · עד ' + source.periodEnd + ' · הוגש ' + source.filed;
}

function NumbersCard({ report }) {
  const { periods, rows } = report;
  const years = periods.years || [];
  const columns = [
    ...years.map((y) => ({ label: y.label })),
    { kicker: 'רבעון אחרון', label: periods.quarter ? periods.quarter.label : '' },
    { kicker: 'מקביל אשתקד', label: periods.quarterYearAgo ? periods.quarterYearAgo.label : '' },
  ];
  const derived = [periods.quarter, periods.quarterYearAgo].some((p) => p && p.source && p.source.derived);
  const split = [...years, periods.quarter, periods.quarterYearAgo].some(
    (p) => p && p.source && p.source.splitAdjusted
  );
  return (
    <>
      <div className="fr-table-wrap">
        <table className="fr-table">
          <thead>
            <tr>
              <th scope="col">מדד</th>
              {columns.map((c, i) => (
                <th scope="col" key={i} className={i >= years.length ? 'fr-col-quarter' : ''}>
                  {c.kicker && <span className="fr-col-kicker">{c.kicker}</span>}
                  <bdi dir="ltr">{c.label || NOT_FOUND}</bdi>
                </th>
              ))}
              <th scope="col">מגמה (3 שנים)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const meta = ROWS[row.key];
              const trend = row.trend && TREND[row.trend];
              const cells = [...row.years, row.quarter, row.quarterYearAgo];
              return (
                <tr key={row.key}>
                  <th scope="row">{meta.label}</th>
                  {cells.map((v, i) => (
                    <td
                      key={i}
                      className={(isNum(v) ? '' : 'is-missing') + (i >= years.length ? ' fr-col-quarter' : '')}
                    >
                      <bdi dir="ltr">{meta.fmt(v)}</bdi>
                    </td>
                  ))}
                  <td className={'fr-trend ' + (trend ? trend.cls : 'is-missing')}>
                    {trend ? trend.mark + ' ' + trend.text : NOT_FOUND}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="fr-sources">
        {[...years, periods.quarter, periods.quarterYearAgo].filter(Boolean).map((p) => (
          <li key={p.label}>
            <bdi dir="ltr">{p.label}</bdi>: <bdi dir="ltr">{sourceText(p.source)}</bdi>
          </li>
        ))}
      </ul>
      {(derived || split) && (
        <p className="fr-note">
          {derived && 'נתוני רבעון מחושבים מההפרש בין הדוחות המצטברים של אותה שנה. '}
          {split && 'נתוני מניות ו־EPS מלפני פיצול מניה הותאמו ליחס הפיצול.'}
        </p>
      )}
    </>
  );
}

function growthFindings(g) {
  const pace =
    isNum(g.revenueGrowthLast) && isNum(g.revenueGrowthPrev)
      ? 'הכנסות ' +
        fmtSignedPct(g.revenueGrowthLast) +
        ' בשנה האחרונה, לעומת ' +
        fmtSignedPct(g.revenueGrowthPrev) +
        ' בשנה שלפניה: ' +
        (g.revenueGrowthLast > g.revenueGrowthPrev ? 'הצמיחה מאיצה' : 'הצמיחה מאטה') +
        (isNum(g.quarterRevenueGrowth)
          ? '. ברבעון האחרון ' + fmtSignedPct(g.quarterRevenueGrowth) + ' מול הרבעון המקביל.'
          : '.')
      : NOT_FOUND;
  const leverage =
    isNum(g.operatingGrowthLast) && isNum(g.revenueGrowthLast)
      ? 'רווח תפעולי ' +
        fmtSignedPct(g.operatingGrowthLast) +
        ' מול הכנסות ' +
        fmtSignedPct(g.revenueGrowthLast) +
        ': ' +
        (g.operatingGrowthLast > g.revenueGrowthLast
          ? 'הרווח צומח מהר מההכנסות (יש מינוף תפעולי).'
          : 'הרווח צומח לאט מההכנסות (אין מינוף תפעולי בשנה האחרונה).')
      : NOT_FOUND;
  const cash = isNum(g.cashToProfit)
    ? 'התזרים השוטף הוא ' +
      fmtPct(g.cashToProfit, 0) +
      ' מהרווח הנקי בשנה האחרונה' +
      (isNum(g.cashToProfit3Y) ? ', ו־' + fmtPct(g.cashToProfit3Y, 0) + ' בסיכום שלוש שנים.' : '.')
    : NOT_FOUND;
  const working =
    isNum(g.receivablesGrowth) || isNum(g.inventoryGrowth)
      ? [
          isNum(g.receivablesGrowth) ? 'לקוחות ' + fmtSignedPct(g.receivablesGrowth) : null,
          isNum(g.inventoryGrowth) ? 'מלאי ' + fmtSignedPct(g.inventoryGrowth) : null,
          isNum(g.revenueGrowthLast) ? 'מול הכנסות ' + fmtSignedPct(g.revenueGrowthLast) : null,
        ]
          .filter(Boolean)
          .join(', ') +
        (isNum(g.revenueGrowthLast) &&
        ((isNum(g.inventoryGrowth) && g.inventoryGrowth > g.revenueGrowthLast) ||
          (isNum(g.receivablesGrowth) && g.receivablesGrowth > g.revenueGrowthLast))
          ? '. ההון החוזר צומח מהר מההכנסות.'
          : '.')
      : NOT_FOUND;
  const runway =
    g.fcfPositive == null
      ? NOT_FOUND
      : g.fcfPositive
        ? 'התזרים החופשי חיובי, החברה לא שורפת מזומן.'
        : isNum(g.runwayYears)
          ? 'החברה שורפת מזומן. בקצב השנה האחרונה המזומן יספיק לכ־' + Number(g.runwayYears).toFixed(1) + ' שנים.'
          : 'החברה שורפת מזומן, ולא נמצא נתון מזומן לחישוב.';
  return [
    ['קצב הצמיחה: מאיץ או מאט', pace],
    ['מינוף תפעולי', leverage],
    ['תזרים מול רווח', cash],
    ['הון חוזר: מלאי ולקוחות', working],
    ['צורך בגיוס', runway],
  ];
}

function capitalFindings(c) {
  const shares = c.shares.filter(isNum);
  const sharesText =
    shares.length >= 2
      ? fmtCount(shares[0]) +
        ' ← ' +
        fmtCount(shares[shares.length - 1]) +
        ' (' +
        fmtSignedPct(c.sharesChange) +
        '): ' +
        (c.sharesChange > 0.01 ? 'יש דילול.' : c.sharesChange < -0.01 ? 'מספר המניות יורד.' : 'כמעט ללא שינוי.')
      : NOT_FOUND;
  const uses =
    isNum(c.buybacks) || isNum(c.dividends)
      ? 'רכישה עצמית ' +
        fmtMoney(c.buybacks || 0) +
        ' ודיבידנד ' +
        fmtMoney(c.dividends || 0) +
        ' בשנה האחרונה' +
        (isNum(c.fcf) ? ', מול FCF של ' + fmtMoney(c.fcf) + '.' : '.')
      : 'לא נמצאו רכישה עצמית או דיבידנד בדוח האחרון.';
  const i = c.insider;
  const insider = !i
    ? NOT_FOUND
    : i.sellers || i.buyers
      ? [
          i.sellers ? i.sellers + ' מנהלים מכרו בכ־' + fmtMoney(i.sellValue) : 'אין מכירות',
          i.buyers ? i.buyers + ' קנו בכ־' + fmtMoney(i.buyValue) : 'אין קניות',
        ].join(', ') +
        ' (מאז ' +
        i.since +
        ').'
      : 'לא נמצאו קניות או מכירות של מנהלים מאז ' + (i.since || '') + '.';
  return [
    ['מגמת מספר המניות (3 שנים)', sharesText],
    ['לאן הולך התזרים', uses],
    ['מכירות וקניות של מנהלים (חצי שנה)', insider],
  ];
}

const FLAGS = {
  marginsFalling: 'הכנסות עולות והשוליים התפעוליים יורדים שנתיים ברציפות',
  roicWeak: 'תשואה על ההון המושקע (ROIC) מתחת ל־10%, או יורדת שנתיים ברציפות',
  cashBelowProfit: 'תזרים שוטף מתחת ל־80% מהרווח הנקי בכל שלוש השנים',
  interestAboveOperating: 'הוצאות הריבית גבוהות מהרווח התפעולי',
  sharesRising: 'מספר המניות עולה כל שנה (דילול)',
  shortRunway: 'שורפת מזומן, והמזומן מספיק לפחות משנתיים',
};

function RedFlags({ flags }) {
  return (
    <div className="fr-table-wrap">
      <table className="fr-table fr-flags">
        <thead>
          <tr>
            <th scope="col">נורה אדומה</th>
            <th scope="col">נמצאה?</th>
          </tr>
        </thead>
        <tbody>
          {flags.map((f) => (
            <tr key={f.key}>
              <th scope="row">{FLAGS[f.key]}</th>
              <td className={f.found == null ? 'is-missing' : f.found ? 'fr-flag-on' : 'fr-flag-off'}>
                {f.found == null ? NOT_FOUND : f.found ? 'כן' : 'לא'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Valuation({ v }) {
  const row = (label, own, history, peers) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      <td>
        <bdi dir="ltr">{fmtRatio(own)}</bdi>
      </td>
      <td className={history === undefined ? 'fr-na' : isNum(history) ? '' : 'is-missing'}>
        {history === undefined ? '' : <bdi dir="ltr">{fmtRatio(history)}</bdi>}
      </td>
      <td className={isNum(peers) ? '' : 'is-missing'}>
        <bdi dir="ltr">{fmtRatio(peers)}</bdi>
      </td>
    </tr>
  );
  return (
    <>
      <div className="fr-table-wrap">
        <table className="fr-table">
          <thead>
            <tr>
              <th scope="col">מכפיל</th>
              <th scope="col">החברה</th>
              <th scope="col">ממוצע היסטורי</th>
              <th scope="col">חציון מתחרות</th>
            </tr>
          </thead>
          <tbody>
            {row('מחיר לרווח (P/E)', v.pe, v.peFiveYearAverage, v.pePeers)}
            {row('EV/EBITDA', v.evEbitda, undefined, v.evEbitdaPeers)}
            {row('EV/Sales', v.evSales, undefined, v.evSalesPeers)}
          </tbody>
        </table>
      </div>
      <p className="fr-note">
        {isNum(v.revenueGrowth) && 'צמיחת הכנסות ב־12 החודשים האחרונים: ' + fmtSignedPct(v.revenueGrowth / 100) + '. '}
        {v.peYears ? 'הממוצע ההיסטורי מחושב על ' + v.peYears + ' השנים האחרונות. ' : ''}
        {v.peers && v.peers.length ? (
          <>
            מתחרות להשוואה: <bdi dir="ltr">{v.peers.join(', ')}</bdi>.
          </>
        ) : (
          'לא נמצאו מתחרות להשוואה.'
        )}
      </p>
    </>
  );
}

export default function FundamentalsReport({ report }) {
  const b = report.business || {};
  return (
    <div className="fr">
      <Section title="העסק">
        <Findings
          items={[
            [
              'מה החברה עושה',
              b.description ? (
                <span dir="ltr" className="fr-ltr">
                  {b.description}
                </span>
              ) : (
                NOT_FOUND
              ),
            ],
            [
              'סקטור וענף',
              b.sector || b.industry ? (
                <bdi dir="ltr">{[b.sector, b.industry].filter(Boolean).join(' · ')}</bdi>
              ) : (
                NOT_FOUND
              ),
            ],
          ]}
        />
      </Section>

      <Section title="כרטיס מספרים">
        <NumbersCard report={report} />
      </Section>

      <Section title="איכות הצמיחה והמזומן">
        <Findings items={growthFindings(report.growth || {})} />
      </Section>

      <Section title="הקצאת הון">
        <Findings items={capitalFindings(report.capital || { shares: [] })} />
      </Section>

      <Section
        title="נורות אדומות"
        note="נורה אדומה היא סיבה לבדוק לעומק, לא סיבה לפסול: אולי זה חד־פעמי, משתפר או רגיל בסקטור."
      >
        <RedFlags flags={report.redFlags || []} />
      </Section>

      <Section title="הערכת שווי בהקשר">
        <Valuation v={report.valuation || {}} />
      </Section>

      <p className="fr-footer">
        מקורות: דוחות 10-K ו־10-Q כפי שהוגשו ל־SEC (דרך Finnhub), מכפילים ומתחרות מ־Finnhub, תיאור החברה מ־Yahoo
        Finance. מחקר ולימוד בלבד, לא ייעוץ השקעות.
      </p>
    </div>
  );
}
