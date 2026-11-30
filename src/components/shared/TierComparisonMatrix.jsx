import { useUiLanguage } from '../../context/UiLanguageContext';
import { copyFor } from '../../utils/landingUiCopy';
import React from 'react';
import { TIER_COLUMNS, TIER_ROWS } from '../../constants/tierFeatures';
import planCopy from '../../utils/planCopy';

const TIER_RANK = { free: 0, premium: 1, elite: 2 };
const UPGRADE_COLUMNS = TIER_COLUMNS.filter((column) => column.key !== 'free');
const GENERIC_MATRIX_VALUES = new Set(['Included', 'Signed-in access']);

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function AccessCell({ value }) {
  const language = useUiLanguage();
  const included = value !== false;
  return (
    <span className={'tier-matrix-access ' + (included ? 'is-included' : 'is-excluded')}>
      <span
        className="tier-matrix-status"
        aria-label={included ? copyFor(language, 'Included') : copyFor(language, 'Not included')}
      >
        {included ? <CheckIcon /> : <CrossIcon />}
      </span>
    </span>
  );
}

function getVisibleFeatureDetail(value) {
  if (value === false || GENERIC_MATRIX_VALUES.has(value)) return null;
  return value;
}

function PlanAction({ column, userTier, trialEnded, payingTier, onCheckout }) {
  const language = useUiLanguage();
  if (userTier === column.key) {
    return <span className="tier-matrix-current">{copyFor(language, 'Your plan')}</span>;
  }
  if (TIER_RANK[userTier] > TIER_RANK[column.key]) return null;
  const label = trialEnded
    ? column.key === 'elite'
      ? copyFor(language, 'Get Elite')
      : copyFor(language, 'Continue with Premium')
    : copyFor(language, 'Get ') + column.label;
  return (
    <button
      className={'upgrade-cta tier-matrix-cta tier-matrix-cta-' + column.key}
      onClick={() => onCheckout(column.key)}
      disabled={payingTier === column.key}
    >
      {payingTier === column.key ? copyFor(language, 'Loading…') : label}
    </button>
  );
}

// What each paid plan is for, in one line, and the four things that matter
// most. The complete row-by-row list stays available under "full comparison".
const PLAN_STORY = {
  premium: {
    tagline: 'לבדיקה יומית של השוק',
    highlights: [
      '5 סריקות שוק ב-24 שעות',
      'ניתוח פנדמנטלי ללא הגבלה',
      'גרפי מחיר, סינון ומיון מתקדם',
      'עד 5 סקטורים בכל סריקה',
    ],
  },
  elite: {
    tagline: 'הכלים המלאים, כולל התראות אוטומטיות',
    highlights: ['סריקות ללא הגבלה', 'התראות לטלפון 24/7', 'סריקות מתוזמנות והתראות אישיות', 'כל מה שיש ב-Premium'],
  },
};

function PlanCard({ column, userTier, trialEnded, payingTier, onCheckout }) {
  const language = useUiLanguage();
  const headingId = 'tier-matrix-' + column.key + '-heading';
  const story = PLAN_STORY[column.key] || { tagline: '', highlights: [] };

  return (
    <article className={'tier-matrix-plan ' + (column.featured ? 'is-featured' : '')} aria-labelledby={headingId}>
      <header className="tier-matrix-plan-heading">
        <div className="tier-matrix-plan-title-row">
          <h3 id={headingId} className="tier-matrix-plan-name">
            {column.label}
          </h3>
          {column.featured && <span className="tier-matrix-popular">{copyFor(language, 'Most popular')}</span>}
        </div>
        <p className="tier-matrix-plan-tagline">{story.tagline}</p>
        <div className="tier-matrix-plan-price-row">
          <strong className="tier-matrix-plan-price" dir="ltr">
            {column.price}
          </strong>
          <span className="tier-matrix-plan-once">תשלום חד פעמי לכל החיים</span>
        </div>
        <span className="tier-matrix-plan-details">{planCopy(column.details, language)}</span>
      </header>

      <ul className="tier-matrix-highlights">
        {story.highlights.map((item) => (
          <li key={item}>
            <span className="tier-matrix-highlight-check">
              <CheckIcon />
            </span>
            {item}
          </li>
        ))}
      </ul>

      <footer className="tier-matrix-plan-footer">
        <PlanAction
          column={column}
          userTier={userTier}
          trialEnded={trialEnded}
          payingTier={payingTier}
          onCheckout={onCheckout}
        />
      </footer>
    </article>
  );
}

function FullComparison() {
  const language = useUiLanguage();
  return (
    <details className="tier-matrix-full">
      <summary>השוואה מלאה בין המסלולים</summary>
      <table className="tier-matrix-table">
        <thead>
          <tr>
            <th scope="col">תכונה</th>
            {UPGRADE_COLUMNS.map((column) => (
              <th scope="col" key={column.key}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {TIER_ROWS.map((row) => (
            <tr key={row.label}>
              <th scope="row">{planCopy(row.label, language)}</th>
              {UPGRADE_COLUMNS.map((column) => {
                const value = row[column.key];
                const detail = getVisibleFeatureDetail(value);
                return (
                  <td key={column.key}>
                    <AccessCell value={value} />
                    {detail && <span className="tier-matrix-feature-specific">{planCopy(detail, language)}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default function TierComparisonMatrix({ userTier = 'free', trialEnded = false, payingTier, onCheckout }) {
  const language = useUiLanguage();
  return (
    <div className="tier-matrix-scroll" dir={language === 'he' ? 'rtl' : 'ltr'} lang={language}>
      <div className="tier-matrix" role="group" aria-label={copyFor(language, 'Premium and Elite feature comparison')}>
        {UPGRADE_COLUMNS.map((column) => (
          <PlanCard
            key={column.key}
            column={column}
            userTier={userTier}
            trialEnded={trialEnded}
            payingTier={payingTier}
            onCheckout={onCheckout}
          />
        ))}
      </div>
      <FullComparison />
    </div>
  );
}
