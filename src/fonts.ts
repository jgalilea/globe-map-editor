/**
 * Label fonts: the basic system fonts plus any family from Google Fonts.
 *
 * A Google font is stored in the label as a normal CSS font list whose first family is in
 * double quotes, e.g. `"Cinzel", serif`, so the canvas can use it as is and older versions
 * of the app simply fall back to the generic family. The font is downloaded from Google the
 * first time it is used; the service worker keeps a copy so it also works offline later.
 */
import { t } from './i18n';

export interface FontChoice {
  /** CSS font list stored in the label. */
  value: string;
  name: string;
}

/** Fonts that need no download (the system's own, with fallbacks). */
export const BASIC_FONTS: FontChoice[] = [
  { value: 'Georgia, serif', name: 'Georgia (serif)' },
  { value: "'Palatino Linotype', 'Book Antiqua', Palatino, serif", name: 'Palatino' },
  { value: "'Times New Roman', serif", name: 'Times' },
  { value: "'Trebuchet MS', system-ui, sans-serif", name: 'Sans' },
  { value: "'Courier New', monospace", name: t('Monoespaciada') },
  { value: "Papyrus, fantasy, 'Segoe Script', cursive", name: t('Fantasía') },
  { value: "'Orbitron', 'Eurostile', 'Bank Gothic', 'Arial Black', sans-serif", name: 'Sci-fi' },
];

type Generic = 'serif' | 'sans-serif' | 'monospace' | 'cursive';

/** A selection of Google Fonts that suit maps, grouped for the menu. */
export const GOOGLE_FONT_GROUPS: Array<{ name: string; generic: Generic; families: string[] }> = [
  {
    name: t('Fantasía y medieval'),
    generic: 'serif',
    families: ['Cinzel', 'Cinzel Decorative', 'MedievalSharp', 'Uncial Antiqua', 'IM Fell English', 'IM Fell English SC', 'Pirata One', 'Almendra', 'Almendra SC', 'Metamorphous', 'Grenze Gotisch', 'UnifrakturMaguntia', 'Macondo', 'Eagle Lake'],
  },
  {
    name: t('Clásicas'),
    generic: 'serif',
    families: ['Cormorant Garamond', 'EB Garamond', 'Playfair Display', 'Libre Baskerville', 'Crimson Text', 'Spectral'],
  },
  {
    name: t('Ciencia ficción'),
    generic: 'sans-serif',
    families: ['Orbitron', 'Audiowide', 'Exo 2', 'Rajdhani', 'Michroma', 'Oxanium', 'Syncopate', 'Turret Road', 'Share Tech Mono'],
  },
  {
    name: t('Modernas'),
    generic: 'sans-serif',
    families: ['Josefin Sans', 'Raleway', 'Oswald', 'Montserrat', 'Bebas Neue'],
  },
  {
    name: t('Manuscritas'),
    generic: 'cursive',
    families: ['Caveat', 'Dancing Script', 'Kaushan Script', 'Tangerine', 'Rock Salt'],
  },
];

/** Google Fonts family names: letters, digits and single spaces (also keeps CSS and URLs safe). */
const FAMILY_RE = /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;

export function isValidFamily(family: string): boolean {
  return family.length <= 60 && FAMILY_RE.test(family);
}

/** Tidies what the user typed: trims and collapses spaces. Null when it cannot be a family. */
export function cleanFamily(input: string): string | null {
  const f = input.trim().replace(/\s+/g, ' ');
  return isValidFamily(f) ? f : null;
}

function genericFor(family: string): Generic {
  for (const g of GOOGLE_FONT_GROUPS) if (g.families.includes(family)) return g.generic;
  return /mono/i.test(family) ? 'monospace' : 'serif';
}

/** CSS font list for a Google font, as stored in labels. */
export function googleFontValue(family: string): string {
  return `"${family}", ${genericFor(family)}`;
}

/** The Google family of a stored font list, or null for basic fonts. */
export function googleFamily(font: string): string | null {
  const m = /^"([^"]+)", (?:serif|sans-serif|monospace|cursive)$/.exec(font);
  return m && isValidFamily(m[1]) ? m[1] : null;
}

/** Stylesheet URL for a family (regular, bold and italics when the font has them). */
export function googleFontCssUrl(family: string, styles = true): string {
  const name = encodeURIComponent(family).replace(/%20/g, '+');
  return `https://fonts.googleapis.com/css2?family=${name}${styles ? ':ital,wght@0,400;0,700;1,400;1,700' : ''}&display=swap`;
}

function addStylesheet(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.onload = () => resolve(true);
    link.onerror = () => {
      link.remove();
      resolve(false);
    };
    document.head.appendChild(link);
  });
}

const loading = new Map<string, Promise<boolean>>();

/**
 * Downloads a Google font (once). Resolves to false when Google does not have it or there
 * is no connection. Fonts without bold/italic styles are retried with the regular one only.
 */
export function loadGoogleFont(family: string): Promise<boolean> {
  if (!isValidFamily(family)) return Promise.resolve(false);
  let p = loading.get(family);
  if (!p) {
    p = (async () => {
      const ok = (await addStylesheet(googleFontCssUrl(family))) || (await addStylesheet(googleFontCssUrl(family, false)));
      if (!ok) return false;
      try {
        const faces = await document.fonts.load(`16px "${family}"`, 'AaÁñ');
        await Promise.all([document.fonts.load(`bold 16px "${family}"`), document.fonts.load(`italic 16px "${family}"`)]).catch(() => undefined);
        return faces.length > 0;
      } catch {
        return false;
      }
    })();
    loading.set(family, p);
    // A failed attempt (e.g. offline) can be retried later.
    void p.then((ok) => {
      if (!ok) loading.delete(family);
    });
  }
  return p;
}

/** True once the family has been downloaded and can be drawn. */
export function isFontReady(family: string): boolean {
  return [...document.fonts].some((f) => f.family.replace(/"/g, '') === family && f.status === 'loaded');
}
