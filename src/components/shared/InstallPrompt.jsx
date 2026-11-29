import React, { useEffect, useState } from 'react';
import useInstallPrompt from '../../hooks/useInstallPrompt';
import { markPromptShown, usePromptGate } from '../../utils/promptQueue';
import { useUiLanguage } from '../../context/UiLanguageContext';
import { copyFor } from '../../utils/landingUiCopy';

export default function InstallPrompt() {
  const language = useUiLanguage();
  const copy = (value) => copyFor(language, value);
  const { canShow, isIOS, triggerInstall, dismiss } = useInstallPrompt();
  const [visible, setVisible] = useState(false);
  const gateOpen = usePromptGate('install');

  // Delay appearance slightly so it doesn't feel instant/jarring
  useEffect(() => {
    if (!canShow || !gateOpen) return;
    const t = setTimeout(() => {
      markPromptShown();
      setVisible(true);
    }, 2500);
    return () => clearTimeout(t);
  }, [canShow, gateOpen]);

  if (!visible) return null;

  function handleDismiss() {
    setVisible(false);
    dismiss();
  }

  function handleInstall() {
    if (isIOS) return; // iOS: button opens share sheet instructions inline
    triggerInstall().then(() => setVisible(false));
  }

  return (
    <div
      className="install-prompt"
      role="banner"
      aria-label={copy('Add to Home Screen')}
      lang={language}
      dir={language === 'he' ? 'rtl' : 'ltr'}
    >
      <div className="install-prompt-icon" aria-hidden="true">
        <img src="/favicon.svg" alt="" width="36" height="36" />
      </div>

      <div className="install-prompt-body">
        {isIOS ? (
          <>
            <p className="install-prompt-title">{copy('Add Capital Flow to your Home Screen for notifications')}</p>
            <p className="install-prompt-sub">{copy('Open it from the new icon, then allow notifications.')}</p>
            <div className="install-prompt-steps">
              <span className="install-prompt-step install-prompt-step-icon-only" aria-label={copy('More')}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="5" cy="12" r="2" />
                  <circle cx="12" cy="12" r="2" />
                  <circle cx="19" cy="12" r="2" />
                </svg>
              </span>
              <svg
                className="install-prompt-step-arrow"
                width="9"
                height="9"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="9 6 15 12 9 18" />
              </svg>
              <span className="install-prompt-step">
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3v13" />
                  <path d="M7 8l5-5 5 5" />
                  <rect x="5" y="13" width="14" height="8" rx="2" />
                </svg>
                {copy('Share')}
              </span>
              <svg
                className="install-prompt-step-arrow"
                width="9"
                height="9"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="9 6 15 12 9 18" />
              </svg>
              <span className="install-prompt-step">
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <path d="M12 8v8M8 12h8" />
                </svg>
                {copy('Add Home')}
              </span>
            </div>
          </>
        ) : (
          <>
            <p className="install-prompt-title">{copy('Add Capital Flow to your home screen')}</p>
            <p className="install-prompt-sub">{copy('One tap — instant access, no app store needed.')}</p>
          </>
        )}
      </div>

      {!isIOS && (
        <button className="install-prompt-cta" onClick={handleInstall}>
          {copy('Install')}
        </button>
      )}

      <button className="install-prompt-close" onClick={handleDismiss} aria-label={copy('Close')}>
        ✕
      </button>
    </div>
  );
}
