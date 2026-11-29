import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// A small "?" next to a financial term. It opens a one-line explanation in
// plain Hebrew and a link to the full guide in the learning center, so a
// newcomer can read any screen without leaving it.
const TERMS = {
  rvol: {
    title: 'נפח יחסי (RVOL)',
    text: 'כמה פעמים הנפח היום גדול מהנפח הממוצע של המניה. 2x = פי שניים מהרגיל.',
    slug: 'relative-volume-rvol',
  },
  marketCap: {
    title: 'שווי שוק',
    text: 'מחיר המניה כפול מספר המניות: כמה החברה כולה שווה בבורסה.',
    slug: 'market-cap',
  },
  movingAverage: {
    title: 'ממוצע נע',
    text: 'מחיר הסגירה הממוצע של מספר הימים האחרונים. מראה לאן המגמה הולכת.',
    slug: 'moving-average',
  },
  maDistance: {
    title: 'מרחק מהממוצע',
    text: 'כמה אחוזים המחיר רחוק מהממוצע הנע. קרוב ל-0% = המחיר כמעט נוגע בממוצע.',
    slug: 'moving-average-scanner',
  },
  sectorVolume: {
    title: 'יחס נפח בסקטור',
    text: 'הנפח של קרן הסקטור היום ביחס לממוצע שלה. מעל 1 = יותר פעילות מהרגיל.',
    slug: 'sector-flow',
  },
  floatShares: {
    title: 'מניות סחירות (Float)',
    text: 'המניות שזמינות בפועל למסחר, בלי מניות של בעלי שליטה ומניות חסומות.',
    slug: 'float',
  },
  shortPercent: {
    title: 'שורט',
    text: 'איזה חלק מהמניות הסחירות מוחזק בפוזיציית שורט: הימור על ירידת המחיר.',
    slug: 'short-interest',
  },
  peRatio: {
    title: 'מכפיל רווח (P/E)',
    text: 'מחיר המניה חלקי הרווח השנתי למניה. כמה שנות רווח המשקיעים משלמים היום.',
    slug: 'pe-ratio',
  },
  pegRatio: {
    title: 'מכפיל צמיחה (PEG)',
    text: 'מכפיל הרווח ביחס לקצב צמיחת הרווחים. עוזר להשוות חברות שצומחות בקצב שונה.',
    slug: 'peg-ratio',
  },
  debtToEquity: {
    title: 'חוב להון',
    text: 'כמה חוב יש לחברה על כל שקל של הון עצמי. גבוה = החברה ממונפת יותר.',
    slug: 'debt-to-equity',
  },
  nextEarningsDate: {
    title: 'פרסום הדוחות הבא',
    text: 'מתי החברה מפרסמת את הדוח הרבעוני הבא. סביב הדוח המחיר והנפח זזים יותר.',
    slug: 'eps',
  },
};

export default function TermHint({ term }) {
  const info = TERMS[term];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const popRef = useRef(null);
  const wrapRef = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.type === 'keydown' && event.key !== 'Escape') return;
      if (
        event.type === 'pointerdown' &&
        ((wrapRef.current && wrapRef.current.contains(event.target)) ||
          (popRef.current && popRef.current.contains(event.target)))
      )
        return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  if (!info) return null;
  return (
    <span className="term-hint" ref={wrapRef}>
      <button
        type="button"
        className="term-hint-btn"
        aria-label={'מה זה ' + info.title + '?'}
        aria-expanded={open}
        aria-controls={id}
        onClick={(event) => {
          event.stopPropagation();
          // Table headers clip their content, so the explanation is placed in
          // a layer of its own, under the button and kept inside the screen.
          const rect = event.currentTarget.getBoundingClientRect();
          const width = Math.min(280, window.innerWidth - 24);
          const right = Math.min(
            Math.max(window.innerWidth - rect.right - width / 2 + rect.width / 2, 12),
            window.innerWidth - width - 12
          );
          setPos({ top: rect.bottom + 8, right, width });
          setOpen((value) => !value);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        ?
      </button>
      {open &&
        pos &&
        createPortal(
          <span
            className="term-hint-pop"
            id={id}
            role="note"
            ref={popRef}
            style={{ top: pos.top, right: pos.right, width: pos.width }}
            onClick={(event) => event.stopPropagation()}
          >
            <strong>{info.title}</strong>
            <span>{info.text}</span>
            <a href={'/learn/' + info.slug} target="_blank" rel="noopener noreferrer">
              להסבר המלא ←
            </a>
          </span>,
          document.body
        )}
    </span>
  );
}
