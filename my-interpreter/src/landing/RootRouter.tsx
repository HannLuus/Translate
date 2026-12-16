import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { PricingPage } from './PricingPage';
import { LandingPage } from './LandingPage';
import { PrivacyPage, RefundPage, TermsPage } from '../legal/LegalPages';

const LazyAuthApp = lazy(() => import('../App'));

function normalizePath(raw: string): string {
  const clean = raw.replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

function hasAuthParamsOrSession(): boolean {
  if (typeof window === 'undefined') return false;
  const search = window.location.search;
  const hash = window.location.hash;
  if (
    hash.includes('access_token=') ||
    hash.includes('type=recovery') ||
    hash.includes('type=signup') ||
    search.includes('code=') ||
    search.includes('type=recovery') ||
    search.includes('link-inbox=')
  ) {
    return true;
  }
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const raw = window.localStorage.getItem(key);
        if (raw && raw.includes('access_token')) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function RootRouter() {
  const [pathname, setPathname] = useState<string>(() => normalizePath(window.location.pathname));
  const [hasSessionHint, setHasSessionHint] = useState<boolean>(() => hasAuthParamsOrSession());

  useEffect(() => {
    const onPopState = () => {
      setPathname(normalizePath(window.location.pathname));
      // Never downgrade: supabase-js clears the #access_token hash (firing popstate) a moment
      // BEFORE it stores the session, which used to bounce reset/confirm links to the landing page.
      // Signed-out users are handled inside the app (AppGate shows the landing page).
      setHasSessionHint((prev) => prev || hasAuthParamsOrSession());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((path: string) => {
    const next = normalizePath(path);
    if (next !== normalizePath(window.location.pathname)) {
      window.history.pushState({}, '', next);
    }
    setPathname(next);
    setHasSessionHint((prev) => prev || hasAuthParamsOrSession());
    window.scrollTo(0, 0);
  }, []);

  const isIndexablePublicRoute =
    pathname === '/pricing' ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname === '/refund' ||
    (pathname === '/' && !hasSessionHint);

  useEffect(() => {
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!isIndexablePublicRoute) {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.name = 'robots';
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.content = 'noindex, nofollow';
    } else if (robotsMeta) {
      robotsMeta.content = 'index, follow';
    }
  }, [isIndexablePublicRoute]);

  if (pathname === '/pricing') {
    return <PricingPage onNavigate={navigate} isSignedIn={hasSessionHint} />;
  }
  if (pathname === '/terms') {
    return <TermsPage onNavigate={navigate} isSignedIn={hasSessionHint} />;
  }
  if (pathname === '/privacy') {
    return <PrivacyPage onNavigate={navigate} isSignedIn={hasSessionHint} />;
  }
  if (pathname === '/refund') {
    return <RefundPage onNavigate={navigate} isSignedIn={hasSessionHint} />;
  }

  if (pathname !== '/login' && pathname !== '/signup' && !hasSessionHint) {
    return <LandingPage onNavigate={navigate} isSignedIn={false} />;
  }

  return (
    <Suspense
      fallback={
        <div style={{ padding: '2rem', textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
          Loading…
        </div>
      }
    >
      <LazyAuthApp />
    </Suspense>
  );
}
