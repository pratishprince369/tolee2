import en from './en.json';
import hi from './hi.json';

export type SupportedLanguage = 'en' | 'hi';

export type I18nKey = keyof typeof en;

const DICTIONARIES: Record<SupportedLanguage, Record<string, string>> = {
  en,
  hi,
};

export function normalizeLanguage(raw?: string | null): SupportedLanguage {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'hi' || val.startsWith('hindi')) return 'hi';
  return 'en';
}

export function toProfileLanguageLabel(lang: SupportedLanguage): string {
  return lang === 'hi' ? 'Hindi (IN)' : 'English (US)';
}

export function translate(
  lang: SupportedLanguage,
  key: I18nKey,
  vars?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[lang] || DICTIONARIES.en;
  let template = dict[key] ?? DICTIONARIES.en[key] ?? String(key);
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
    }
  }
  return template;
}
