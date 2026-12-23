import { useEffect, useId, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarPlus,
  CreditCard,
  FolderOpen,
  HelpCircle,
  KeyRound,
  LogOut,
  Mail,
  Menu,
  Mic,
  MoreHorizontal,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { LanguageSwitch, useI18n } from '../i18n';

export interface AppMenuProps {
  userEmail: string | null | undefined;
  isOwner: boolean;
  balanceLabel: string;
  balanceTitle?: string;
  feedbackHref: string;
  sessionActive?: boolean;
  onBookTime: () => void;
  onPurchases: () => void;
  onSavedMeetings: () => void;
  onPrepareMeeting: () => void;
  onPeople: () => void;
  onHelp: () => void;
  onDeviceCheck: () => void;
  onChangePassword: () => void;
  onInviteAddresses?: () => void;
  onInviteHelp?: () => void;
  onOwnerDashboard: () => void;
  onSignOut: () => void;
}

export function AppMenu({
  userEmail,
  isOwner,
  balanceLabel,
  balanceTitle,
  feedbackHref,
  sessionActive = false,
  onBookTime,
  onPurchases,
  onSavedMeetings,
  onPrepareMeeting,
  onPeople,
  onHelp,
  onDeviceCheck,
  onChangePassword,
  onInviteAddresses,
  onInviteHelp,
  onOwnerDashboard,
  onSignOut,
}: AppMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const mobileBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);
  const lastTriggerRef = useRef<'mobile' | 'desktop'>('mobile');

  // Lock page scroll while the menu is open on mobile, and manage focus.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const isMobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches;
      const prevOverflow = document.body.style.overflow;
      if (isMobile) {
        document.body.style.overflow = 'hidden';
      }
      // Move focus into the menu on next frame so DOM is mounted.
      const raf = requestAnimationFrame(() => {
        if (isMobile && closeBtnRef.current) {
          closeBtnRef.current.focus();
        } else if (panelRef.current) {
          const firstInteractive = panelRef.current.querySelector<HTMLElement>(
            'button:not([disabled]), a[href]',
          );
          if (firstInteractive) {
            firstInteractive.focus();
          } else {
            panelRef.current.focus();
          }
        }
      });

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setOpen(false);
        }
      };
      window.addEventListener('keydown', onKeyDown);

      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', onKeyDown);
        if (isMobile) {
          document.body.style.overflow = prevOverflow;
        }
      };
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const trigger =
        lastTriggerRef.current === 'desktop' ? desktopBtnRef.current : mobileBtnRef.current;
      trigger?.focus();
    }
  }, [open]);

  const closeAndRun = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const toggleFrom = (source: 'mobile' | 'desktop') => {
    lastTriggerRef.current = source;
    setOpen((prev) => !prev);
  };

  return (
    <div className={`app-menu${sessionActive ? ' app-menu--session' : ''}`}>
      {/* Mobile / small tablet (<= 899px): single 44x44 hamburger button */}
      <button
        ref={mobileBtnRef}
        type="button"
        className="app-menu__hamburger"
        aria-label={t('menuLabel')}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => toggleFrom('mobile')}
      >
        <Menu size={22} aria-hidden />
      </button>

      {/* Desktop (>= 900px): tidy inline bar + "... More" trigger */}
      <div className="app-menu__desktop-bar">
        {isOwner ? (
          <span className="app__account-badge">{t('ownerBadge')}</span>
        ) : (
          <>
            <button
              type="button"
              className="app__account-balance app__account-balance--btn"
              onClick={onPurchases}
              title={balanceTitle}
            >
              {balanceLabel}
            </button>
            <button
              type="button"
              className="app__btn app__btn--start app__account-btn"
              onClick={onBookTime}
            >
              {t('bookTime')}
            </button>
          </>
        )}
        <button
          type="button"
          className="app__btn app__btn--secondary app__account-btn"
          onClick={onSavedMeetings}
        >
          {t('savedMeetings')}
        </button>
        <button
          type="button"
          className="app__btn app__btn--secondary app__account-btn"
          onClick={onHelp}
        >
          {t('help')}
        </button>
        <button
          ref={desktopBtnRef}
          type="button"
          className="app__btn app__btn--secondary app__account-btn app-menu__more-btn"
          aria-expanded={open}
          aria-haspopup="menu"
          aria-controls={menuId}
          onClick={() => toggleFrom('desktop')}
        >
          <MoreHorizontal size={16} aria-hidden />
          <span>{t('menuMore')}</span>
        </button>
      </div>

      {/* Shared slide-in drawer (mobile) / dropdown panel (desktop) */}
      {open && (
        <>
          <div
            className="app-menu__backdrop"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div
            id={menuId}
            ref={panelRef}
            className="app-menu__panel"
            role="dialog"
            aria-modal="true"
            aria-label={t('menuLabel')}
            tabIndex={-1}
          >
            <div className="app-menu__panel-header">
              <span className="app-menu__panel-title">{t('menuLabel')}</span>
              <button
                ref={closeBtnRef}
                type="button"
                className="app-menu__close"
                aria-label={t('menuClose')}
                onClick={() => setOpen(false)}
              >
                <X size={20} aria-hidden />
              </button>
            </div>

            <div className="app-menu__scroll">
              {/* Account group */}
              <div className="app-menu__group">
                <div className="app-menu__group-label">{t('menuGroupAccount')}</div>
                {userEmail && (
                  <div className="app-menu__email" title={userEmail}>
                    {userEmail}
                  </div>
                )}
                <div className="app-menu__balance-line app-menu__mobile-only">
                  {isOwner ? t('ownerBadge') : balanceLabel}
                </div>
                {!isOwner && (
                  <button
                    type="button"
                    className="app-menu__item app-menu__item--accent app-menu__mobile-only"
                    onClick={() => closeAndRun(onBookTime)}
                  >
                    <CalendarPlus size={18} aria-hidden />
                    <span>{t('bookTime')}</span>
                  </button>
                )}
                {!isOwner && (
                  <button
                    type="button"
                    className="app-menu__item"
                    onClick={() => closeAndRun(onPurchases)}
                  >
                    <CreditCard size={18} aria-hidden />
                    <span>{t('purchases')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="app-menu__item"
                  onClick={() => closeAndRun(onChangePassword)}
                >
                  <KeyRound size={18} aria-hidden />
                  <span>{t('changePassword')}</span>
                </button>
                {onInviteAddresses && (
                  <button
                    type="button"
                    className="app-menu__item"
                    onClick={() => closeAndRun(onInviteAddresses)}
                  >
                    <Mail size={18} aria-hidden />
                    <span>{t('inviteAddressesTitle')}</span>
                  </button>
                )}
              </div>

              {/* Meetings group */}
              <div className="app-menu__group">
                <div className="app-menu__group-label">{t('menuGroupMeetings')}</div>
                <button
                  type="button"
                  className="app-menu__item app-menu__mobile-only"
                  onClick={() => closeAndRun(onSavedMeetings)}
                >
                  <FolderOpen size={18} aria-hidden />
                  <span>{t('savedMeetings')}</span>
                </button>
                <button
                  type="button"
                  className="app-menu__item"
                  onClick={() => closeAndRun(onPrepareMeeting)}
                >
                  <BookOpen size={18} aria-hidden />
                  <span>{t('prepTutReopenBtn')}</span>
                </button>
                <button
                  type="button"
                  className="app-menu__item"
                  data-testid="menu-people"
                  onClick={() => closeAndRun(onPeople)}
                >
                  <Users size={18} aria-hidden />
                  <span>{t('peopleMenu')}</span>
                </button>
              </div>

              {/* Help group */}
              <div className="app-menu__group">
                <div className="app-menu__group-label">{t('menuGroupHelp')}</div>
                <button
                  type="button"
                  className="app-menu__item app-menu__mobile-only"
                  onClick={() => closeAndRun(onHelp)}
                >
                  <HelpCircle size={18} aria-hidden />
                  <span>{t('help')}</span>
                </button>
                <button
                  type="button"
                  className="app-menu__item"
                  onClick={() => closeAndRun(onDeviceCheck)}
                >
                  <Mic size={18} aria-hidden />
                  <span>{t('deviceCheckOpenBtn')}</span>
                </button>
                {onInviteHelp && (
                  <button
                    type="button"
                    className="app-menu__item"
                    onClick={() => closeAndRun(onInviteHelp)}
                  >
                    <Mail size={18} aria-hidden />
                    <span>{t('inviteHelpModalTitle')}</span>
                  </button>
                )}
                <a
                  className="app-menu__item"
                  href={feedbackHref}
                  onClick={() => setOpen(false)}
                >
                  <Mail size={18} aria-hidden />
                  <span>{t('sendFeedback')}</span>
                </a>
              </div>

              {/* Language group */}
              <div className="app-menu__group">
                <div className="app-menu__group-label">{t('menuGroupLanguage')}</div>
                <div className="app-menu__lang-wrap">
                  <LanguageSwitch className="app-menu__lang-switch" />
                </div>
              </div>

              {/* Owner only */}
              {isOwner && (
                <div className="app-menu__group">
                  <div className="app-menu__group-label">{t('menuGroupOwner')}</div>
                  <button
                    type="button"
                    className="app-menu__item"
                    onClick={() => closeAndRun(onOwnerDashboard)}
                  >
                    <ShieldCheck size={18} aria-hidden />
                    <span>{t('ownerDashboard')}</span>
                  </button>
                </div>
              )}

              {/* Sign out at the bottom, separated, in red text */}
              <div className="app-menu__group app-menu__group--footer">
                <button
                  type="button"
                  className="app-menu__item app-menu__item--danger"
                  onClick={() => closeAndRun(onSignOut)}
                >
                  <LogOut size={18} aria-hidden />
                  <span>{t('signOut')}</span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
