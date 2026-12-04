/**
 * Light, dark or automatic (the system's setting, the default) interface theme.
 *
 * Automatic needs no script: the stylesheet follows `prefers-color-scheme` while <html> has
 * no `data-theme`, so the page never flashes the wrong colours while it loads. Light or dark
 * set `data-theme` and are saved in this browser.
 */
export type Theme = 'auto' | 'light' | 'dark';

export const THEMES: Theme[] = ['auto', 'light', 'dark'];

const STORAGE_KEY = 'globe-map-editor-theme';
const systemLight = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: light)') : null;
const listeners = new Set<() => void>();

function saved(): Theme {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // Storage blocked: automatic.
  }
  return 'auto';
}

let current: Theme = saved();

export function getTheme(): Theme {
  return current;
}

/** True when the colours in use are the light ones (chosen, or the system's in automatic). */
export function isLight(): boolean {
  return current === 'light' || (current === 'auto' && !!systemLight?.matches);
}

/** Puts the theme on the page: `data-theme` and the browser's bar colour. */
export function applyTheme(): void {
  const root = document.documentElement;
  if (current === 'auto') delete root.dataset.theme;
  else root.dataset.theme = current;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isLight() ? '#ffffff' : '#161d2c');
}

/** Changes the theme, saves it and tells the views that draw their own colours. */
export function setTheme(theme: Theme): void {
  current = theme;
  try {
    if (theme === 'auto') globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, theme);
  } catch {
    // Not saved: it still applies now.
  }
  applyTheme();
  for (const f of listeners) f();
}

/** Called when the colours change: a new choice, or the system switching in automatic. */
export function onThemeChange(f: () => void): void {
  listeners.add(f);
}

systemLight?.addEventListener('change', () => {
  if (current !== 'auto') return;
  applyTheme();
  for (const f of listeners) f();
});

/** Background around the map in the flat view (a canvas, so not from the stylesheet). */
export function mapBackground(): string {
  return isLight() ? '#e3e8f0' : '#0d1117';
}
