import type { ReactNode } from 'react';
import {
  BRAND_BY,
  BRAND_COMPANY,
  BRAND_NAME,
  BRAND_URL,
  SUPPORT_EMAIL,
} from '../brand';
import { LanguageSwitch, useI18n } from '../i18n';
import './landing.css';

export interface PublicLayoutProps {
  children: ReactNode;
  onNavigate: (path: string) => void;
  isSignedIn?: boolean;
}

export function PublicLayout({ children, onNavigate, isSignedIn }: PublicLayoutProps) {
  const { t } = useI18n();
  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="pub-shell">
      <header className="pub-header">
        <div className="pub-container pub-header__inner">
          <a
            href="/"
            className="pub-brand"
            onClick={(e) => handleNav(e, '/')}
          >
            <span>{BRAND_NAME}</span>
            <span className="pub-brand__by">{BRAND_BY}</span>
          </a>

          <nav className="pub-nav" aria-label="Primary">
            <LanguageSwitch />
            <a
              href="/pricing"
              className="pub-nav__link"
              onClick={(e) => handleNav(e, '/pricing')}
            >
              {t('navPricing')}
            </a>
            {isSignedIn ? (
              <a
                href="/"
                className="pub-btn pub-btn--primary pub-btn--sm"
                onClick={(e) => handleNav(e, '/')}
              >
                {t('navOpenApp')}
              </a>
            ) : (
              <>
                <a
                  href="/login"
                  className="pub-nav__link"
                  onClick={(e) => handleNav(e, '/login')}
                >
                  {t('navLogin')}
                </a>
                <a
                  href="/signup"
                  className="pub-btn pub-btn--primary pub-btn--sm"
                  onClick={(e) => handleNav(e, '/signup')}
                >
                  {t('navTryFree')}
                </a>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="pub-main">{children}</main>

      <footer className="pub-footer">
        <div className="pub-container pub-footer__inner">
          <div>
            {t('footerBuiltBy')}{' '}
            <a href={BRAND_URL} target="_blank" rel="noopener noreferrer">
              {BRAND_COMPANY}
            </a>{' '}
            ·{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          </div>
          <div className="pub-footer__links">
            <a href="/pricing" onClick={(e) => handleNav(e, '/pricing')}>
              {t('navPricing')}
            </a>
            <a href="/terms" onClick={(e) => handleNav(e, '/terms')}>
              {t('footerTerms')}
            </a>
            <a href="/privacy" onClick={(e) => handleNav(e, '/privacy')}>
              {t('footerPrivacy')}
            </a>
            <a href="/refund" onClick={(e) => handleNav(e, '/refund')}>
              {t('footerRefunds')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
