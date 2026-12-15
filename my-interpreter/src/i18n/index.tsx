/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { en, type TranslationKey } from './en';
import { my } from './my';

export type Lang = 'en' | 'my';

const STORAGE_KEY = 'mma-lang';

const DICTS: Record<Lang, Record<TranslationKey, string>> = { en, my };

export function detectInitialLang(): Lang {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'my') return saved;
  } catch {
    // ignore storage errors
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  return nav.toLowerCase().startsWith('my') ? 'my' : 'en';
}

export function getSavedLang(): Lang {
  return detectInitialLang();
}

export function t(
  lang: Lang,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const template = DICTS[lang][key] ?? DICTS.en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : `{${k}}`,
  );
}

interface I18nContextValue {
  lang: Lang;
  setLang: (next: Lang) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => detectInitialLang());

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const translate = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => t(lang, key, vars),
    [lang],
  );

  return (
    <I18nContext.Provider value={{ lang, setLang, t: translate }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      lang: detectInitialLang(),
      setLang: () => {},
      t: (key, vars) => t('en', key, vars),
    };
  }
  return ctx;
}

export function LanguageSwitch({ className = '' }: { className?: string }) {
  const { lang, setLang, t: tr } = useI18n();
  return (
    <div className={`lang-switch ${className}`.trim()} role="group" aria-label={tr('langSwitchLabel')}>
      <button
        type="button"
        className={`lang-switch__btn ${lang === 'en' ? 'is-active' : ''}`}
        aria-pressed={lang === 'en'}
        onClick={() => setLang('en')}
      >
        English
      </button>
      <button
        type="button"
        className={`lang-switch__btn ${lang === 'my' ? 'is-active' : ''}`}
        aria-pressed={lang === 'my'}
        onClick={() => setLang('my')}
      >
        မြန်မာ
      </button>
    </div>
  );
}

export type { TranslationKey };
