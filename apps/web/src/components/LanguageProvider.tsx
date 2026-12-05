'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { I18nKey, normalizeLanguage, SupportedLanguage, translate } from '@/lib/i18n';

interface LanguageContextValue {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: 'en',
  setLanguage: () => {},
  t: (key, vars) => translate('en', key, vars),
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [language, setLanguageState] = useState<SupportedLanguage>('en');

  useEffect(() => {
    try {
      const cached = localStorage.getItem('tolee_lang');
      if (cached) setLanguageState(normalizeLanguage(cached));
    } catch {}
  }, []);

  useEffect(() => {
    if (status !== 'authenticated') return;
    fetch('/api/user/language', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && d.language) {
          const norm = normalizeLanguage(d.language);
          setLanguageState(norm);
          try {
            localStorage.setItem('tolee_lang', norm);
          } catch {}
        }
      })
      .catch(() => {});
  }, [status]);

  const setLanguage = useCallback((lang: SupportedLanguage) => {
    const norm = normalizeLanguage(lang);
    setLanguageState(norm);
    try {
      localStorage.setItem('tolee_lang', norm);
    } catch {}
    if (status === 'authenticated') {
      fetch('/api/user/language', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: norm }),
      }).catch(() => {});
    }
  }, [status]);

  const t = useCallback(
    (key: I18nKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  return <LanguageContext.Provider value={{ language, setLanguage, t }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
