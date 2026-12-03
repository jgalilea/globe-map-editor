/**
 * Interface language. The Spanish text is the key; `EN` (i18n-en.ts) has its English
 * version. Placeholders {0}, {1}… are filled with the extra arguments of `t()`.
 *
 * The language is chosen once at start-up (saved choice, else the browser's language) and
 * changing it reloads the page, so module-level texts can be translated when they load.
 */
import { EN } from './i18n-en';

export type Lang = 'es' | 'en';

export const LANGS: Array<{ id: Lang; name: string }> = [
  { id: 'es', name: 'Español' },
  { id: 'en', name: 'English' },
];

const STORAGE_KEY = 'globe-map-editor-lang';

function detect(): Lang {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (saved === 'es' || saved === 'en') return saved;
  } catch {
    // Storage blocked: use the browser language.
  }
  // Outside a browser (unit tests, Node also has `navigator`): Spanish, the source language.
  if (typeof window === 'undefined') return 'es';
  const nav = globalThis.navigator?.language ?? 'es';
  // Spanish for Spanish browsers, English for everyone else.
  return nav.toLowerCase().startsWith('es') ? 'es' : 'en';
}

let current: Lang = detect();

export function getLang(): Lang {
  return current;
}

/** Changes the language for this session (and saves it for the next visits). */
export function setLang(lang: Lang, persist = true): void {
  current = lang;
  if (!persist) return;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, lang);
  } catch {
    // Not saved: it still applies now.
  }
}

/** BCP 47 tag of the current language (for <html lang>). */
export function langTag(): string {
  return current;
}

/** Translates a Spanish interface text, filling {0}, {1}… with `args`. */
export function t(es: string, ...args: Array<string | number>): string {
  const text = current === 'en' ? (EN[es] ?? es) : es;
  return args.length ? text.replace(/\{(\d+)\}/g, (m: string, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : text;
}

/** Default names that follow the language while the user has not changed them. */
const DEFAULT_NAMES = ['Mi mundo', 'Nombres', 'Rutas', 'Regiones', 'Continentes'];

function inLang(es: string, lang: Lang): string {
  return lang === 'en' ? (EN[es] ?? es) : es;
}

/** If `name` is a default name in `from`, the same default in `to`; otherwise `name`. */
export function translateDefault(name: string, from: Lang, to: Lang): string {
  const key = DEFAULT_NAMES.find((k) => inLang(k, from) === name);
  return key ? inLang(key, to) : name;
}
