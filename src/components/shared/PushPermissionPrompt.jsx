import React, { useEffect, useState } from 'react';
import { markPromptShown, usePromptGate } from '../../utils/promptQueue';

export default function PushPermissionPrompt({ user, canNotify, pushSupported, pushBusy, pushError, enablePush }) {
  const [dismissed, setDismissed] = useState(false);
  const gateOpen = usePromptGate('push');

  // Everyone with Elite feature access gets asked — that includes every
  // account during its 7-day free trial, not just paid Elite. Fall back to
  // the raw tier check if the parent didn't pass canNotify (e.g. in tests).
  const hasAccess = canNotify != null ? !!canNotify : !!(user && (user.tier === 'elite' || user.elite_access));
  const storageKey = user ? 'vs_push_prompted_' + user.id : null;
  const [alreadyPrompted] = useState(() => {
    if (!storageKey) return true;
    try {
      return !!localStorage.getItem(storageKey);
    } catch (e) {
      return false;
    }
  });

  const canShow =
    hasAccess &&
    pushSupported &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'default' &&
    !alreadyPrompted &&
    !dismissed &&
    gateOpen;

  useEffect(() => {
    if (canShow) markPromptShown();
  }, [canShow]);

  if (!canShow) return null;

  function markPrompted() {
    if (storageKey) localStorage.setItem(storageKey, '1');
    setDismissed(true);
  }

  function handleEnable() {
    enablePush()
      .then(markPrompted)
      .catch(() => {});
  }

  return (
    <div
      className="upgrade-overlay"
      onClick={markPrompted}
      role="dialog"
      aria-modal="true"
      aria-label="הפעלת התראות למכשיר"
    >
      <div className="push-prompt-modal" onClick={(e) => e.stopPropagation()}>
        <div className="push-prompt-glow" aria-hidden="true" />

        <div className="push-prompt-icon-wrap">
          <div className="push-prompt-icon-ring">
            <span className="push-prompt-bell" role="img" aria-label="פעמון">
              🔔
            </span>
          </div>
        </div>

        <h2 className="push-prompt-headline">הישאר מעודכן</h2>
        <p className="push-prompt-subtext">
          קבל התראה כשמניה עוברת את הסף שהגדרת — <strong>גם כשהאפליקציה סגורה.</strong> אפשר גם לתזמן סריקות לקבלת
          תוצאות אוטומטית.
        </p>

        <button className="push-prompt-enable-btn" onClick={handleEnable} disabled={pushBusy}>
          {pushBusy ? 'מפעילים…' : '🔔  הפעלת התראות'}
        </button>

        {pushError && <div className="notif-settings-error">{pushError}</div>}

        <button className="push-prompt-dismiss" onClick={markPrompted}>
          לא עכשיו
        </button>
      </div>
    </div>
  );
}
