import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import AlertBell from './AlertBell';
import UserAvatar from './UserAvatar';

const ProfileModal = lazy(() => import('./ProfileModal'));

function TierBadgeOrUpgrade({ isElite, isPremium, isTrial, user, onUpgrade, onSignIn }) {
  if (isElite) {
    return <span className="topbar-premium-badge tier-elite">מסלול Elite</span>;
  }
  if (isPremium) {
    return (
      <>
        <button className="topbar-premium-badge tier-premium" onClick={onUpgrade} aria-label="פתיחת מסלולים">
          PREMIUM
        </button>
        <button className="topbar-upgrade-btn" onClick={onUpgrade}>
          שדרוג ל־Elite
        </button>
      </>
    );
  }
  if (isTrial) {
    return (
      <button className="topbar-premium-badge tier-trial" onClick={onUpgrade} aria-label="פתיחת מסלולים">
        ניסיון חינם
      </button>
    );
  }
  const rocket = (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
  if (user) {
    return (
      <button className="topbar-upgrade-btn" onClick={onUpgrade}>
        {rocket}
        בחירת מסלול
      </button>
    );
  }
  return (
    <>
      <button className="topbar-upgrade-btn" onClick={onSignIn}>
        {rocket}
        בחירת מסלול
      </button>
      <button className="topbar-signin-btn" onClick={onSignIn}>
        התחברות
      </button>
    </>
  );
}

function ProfileMenuArrow({ external = false }) {
  return (
    <svg
      className={'topbar-profile-menu-arrow' + (external ? ' topbar-profile-menu-arrow--external' : '')}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      {external ? <path d="M5 11 11 5M7 5h4v4" /> : <path d="m6 3 4 5-4 5" />}
    </svg>
  );
}

export default function Topbar({
  user,
  isElite,
  isPremium,
  isTrial,
  logout,
  page,
  results,
  scanning,
  scanMeta,
  onUpgrade,
  onSignIn,
  notificationsEnabled,
  showAlertPanel,
  onBellClick,
  unreadCount,
  alertHistory,
  onClearAll,
  onClosePanel,
  onRemoveAlert,
  onOpenNotification,
  onToggleNotifications,
  getToken,
  onPasswordChanged,
  onAccountDeleted,
  onOpenScheduling,
  canNotify,
  pushSupported,
  notificationApiSupported,
  notificationPermission,
  pushEnabled,
  pushBusy,
  pushError,
  onEnablePush,
  onDisablePush,
  setPage,
}) {
  const isAdmin = !!(user && user.is_admin);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileModalSection, setProfileModalSection] = useState('account');
  const profileMenuRef = useRef(null);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;

    function closeOnOutsideClick(event) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) setProfileMenuOpen(false);
    }
    function closeOnEscape(event) {
      if (event.key === 'Escape') setProfileMenuOpen(false);
    }

    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [profileMenuOpen]);

  function openProfile(section = 'account') {
    setProfileMenuOpen(false);
    setProfileModalSection(section);
    setProfileModalOpen(true);
  }

  function openUpgradeFromProfile() {
    // The Account Center and the pricing surface are separate modal layers.
    // Close the first one before opening the current shared pricing matrix so
    // mobile never leaves the new modal underneath an obsolete backdrop.
    setProfileModalOpen(false);
    setProfileModalSection(null);
    onUpgrade?.();
  }

  const profileMenuSections = [
    {
      label: 'חשבון',
      items: [{ label: 'החשבון וסביבת העבודה', hint: 'פרטים, מסלול ונתוני שימוש', section: 'account' }],
    },
    {
      label: 'תזמונים והתראות',
      items: [{ label: 'תזמונים והתראות', hint: 'סריקות מתוזמנות והתראות', section: 'automation' }],
    },
    {
      label: 'אבטחה ופרטיות',
      items: [{ label: 'אבטחה ופרטיות', hint: 'סיסמה, מכשירים ונתונים', section: 'security' }],
    },
  ];

  return (
    <>
      <header className="topbar">
        <div className="topbar-left">
          <div className="logo-mark">
            <div className="logo-bar" />
            <div className="logo-bar" />
            <div className="logo-bar" />
          </div>
          <div className="logo-text">
            <h1>
              <strong>Capital</strong> Flow
            </h1>
            <span className="product-release-badge" aria-label="גרסת בטא 0.1.0">
              BETA · v0.1.0
            </span>
          </div>
        </div>
        <div className="topbar-right">
          <TierBadgeOrUpgrade
            isElite={isElite}
            isPremium={isPremium}
            isTrial={isTrial}
            user={user}
            onUpgrade={onUpgrade}
            onSignIn={onSignIn}
          />
          {isAdmin && (
            <a className="topbar-admin-btn" href="/admin" title="ניהול">
              ניהול
            </a>
          )}
          {user && (
            <div className="topbar-profile-wrap" ref={profileMenuRef}>
              <button
                className="topbar-profile-trigger"
                type="button"
                onClick={() => {
                  if (!profileMenuOpen && showAlertPanel) onClosePanel?.();
                  setProfileMenuOpen((open) => !open);
                }}
                aria-label="פתיחת תפריט החשבון"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-controls="profile-menu"
                title="פתיחת החשבון"
              >
                <UserAvatar user={user} className="topbar-profile-avatar" />
              </button>
              {profileMenuOpen && (
                <div id="profile-menu" className="topbar-profile-menu" role="menu" aria-label="תפריט החשבון">
                  <div className="topbar-profile-menu-head">
                    <div className="topbar-profile-menu-email" title={user.email} dir="ltr">
                      {user.email}
                    </div>
                    <span className="topbar-profile-menu-tier">
                      {isElite ? 'ELITE' : isPremium ? 'PREMIUM' : isTrial ? 'ניסיון חינם' : 'חינם'}
                    </span>
                  </div>
                  <div className="topbar-profile-menu-links">
                    {profileMenuSections.map((group) => (
                      <div className="topbar-profile-menu-group" key={group.label}>
                        <div className="topbar-profile-menu-group-label">{group.label}</div>
                        {group.items.map((item) => (
                          <button
                            className="topbar-profile-menu-item"
                            type="button"
                            role="menuitem"
                            key={item.label}
                            aria-label={item.label}
                            onClick={() => openProfile(item.section)}
                          >
                            <span className="topbar-profile-menu-item-copy">
                              <strong>{item.label}</strong>
                              <small>{item.hint}</small>
                            </span>
                            <ProfileMenuArrow />
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                  <div className="topbar-profile-menu-divider" />
                  <button
                    className="topbar-profile-menu-item topbar-profile-menu-item--danger"
                    type="button"
                    role="menuitem"
                    aria-label="התנתקות"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      logout();
                    }}
                  >
                    <span className="topbar-profile-menu-item-copy">
                      <strong>התנתקות</strong>
                    </span>
                    <ProfileMenuArrow external />
                  </button>
                </div>
              )}
            </div>
          )}
          <AlertBell
            notificationsEnabled={notificationsEnabled}
            showAlertPanel={showAlertPanel}
            onBellClick={() => {
              if (!showAlertPanel) setProfileMenuOpen(false);
              onBellClick();
            }}
            unreadCount={unreadCount}
            alertHistory={alertHistory}
            onClearAll={onClearAll}
            onClosePanel={onClosePanel}
            onRemoveAlert={onRemoveAlert}
            onOpenNotification={onOpenNotification}
            onToggleNotifications={onToggleNotifications}
          />
          {page === 'scanner' && results && !scanning && !isPremium && scanMeta && scanMeta.tier === 'premium' && (
            <span className="scan-limit-topbar">{(scanMeta.premium ? scanMeta.premium.used : 0) + '/5 היום'}</span>
          )}
        </div>
      </header>

      <Suspense fallback={null}>
        {profileModalOpen && (
          <ProfileModal
            user={user}
            getToken={getToken}
            initialSection={profileModalSection}
            onClose={() => {
              setProfileModalOpen(false);
              setProfileModalSection(null);
            }}
            onPasswordChanged={onPasswordChanged}
            onAccountDeleted={onAccountDeleted}
            onOpenScheduling={() => {
              setProfileModalOpen(false);
              setProfileModalSection(null);
              onOpenScheduling?.();
            }}
            canNotify={canNotify}
            pushSupported={pushSupported}
            notificationApiSupported={notificationApiSupported}
            notificationPermission={notificationPermission}
            pushEnabled={pushEnabled}
            pushBusy={pushBusy}
            pushError={pushError}
            onEnablePush={onEnablePush}
            onDisablePush={onDisablePush}
            onUpgrade={openUpgradeFromProfile}
          />
        )}
      </Suspense>

      <nav className="nav-tabs">
        <button className={'nav-tab ' + (page === 'scanner' ? 'active' : '')} onClick={() => setPage('scanner')}>
          נפח חריג
        </button>
        <button className={'nav-tab ' + (page === 'flow' ? 'active' : '')} onClick={() => setPage('flow')}>
          סקטורים חמים
        </button>
        <button className={'nav-tab ' + (page === 'ma' ? 'active' : '')} onClick={() => setPage('ma')}>
          ממוצעים נעים
        </button>
        <button
          className={'nav-tab ' + (page === 'fundamentals' ? 'active' : '')}
          onClick={() => setPage('fundamentals')}
        >
          ניתוח פנדמנטלי
        </button>
        <button className={'nav-tab ' + (page === 'watchlist' ? 'active' : '')} onClick={() => setPage('watchlist')}>
          רשימת מעקב
        </button>
      </nav>

      {/* Phones: the same five destinations as an app-style bar at the bottom. */}
      <nav className="bottom-nav" aria-label="ניווט ראשי">
        {BOTTOM_NAV.map((item) => (
          <button
            key={item.page}
            type="button"
            className={'bottom-nav-item' + (page === item.page ? ' active' : '')}
            aria-current={page === item.page ? 'page' : undefined}
            onClick={() => setPage(item.page)}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {item.icon}
            </svg>
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}

const BOTTOM_NAV = [
  {
    page: 'scanner',
    label: 'נפח חריג',
    icon: (
      <>
        <path d="M4 20V10" />
        <path d="M10 20V4" />
        <path d="M16 20v-7" />
        <path d="M22 20H2" />
      </>
    ),
  },
  {
    page: 'flow',
    label: 'סקטורים',
    icon: (
      <>
        <rect x="3" y="3" width="8" height="8" rx="1.5" />
        <rect x="13" y="3" width="8" height="5" rx="1.5" />
        <rect x="13" y="10" width="8" height="11" rx="1.5" />
        <rect x="3" y="13" width="8" height="8" rx="1.5" />
      </>
    ),
  },
  {
    page: 'ma',
    label: 'ממוצעים',
    icon: (
      <>
        <path d="M3 17c3-1 4-8 8-8s5 6 10 4" />
        <path d="M3 21h18" />
      </>
    ),
  },
  {
    page: 'fundamentals',
    label: 'פנדמנטלי',
    icon: (
      <>
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M8 8h8" />
        <path d="M8 12h8" />
        <path d="M8 16h5" />
      </>
    ),
  },
  {
    page: 'watchlist',
    label: 'מעקב',
    icon: <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />,
  },
];
