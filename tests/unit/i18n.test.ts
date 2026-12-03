import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t, translateDefault } from '../../src/i18n';
import { EN } from '../../src/i18n-en';
import { formatDuration, formatNumber } from '../../src/units';

function sources(dir = 'src'): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
}

/** Every `t('…')` key written in the code. */
function usedKeys(): string[] {
  const keys = new Set<string>();
  for (const f of sources()) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\'/g, "'"));
  }
  return [...keys];
}

afterEach(() => setLang('es', false));

describe('idiomas', () => {
  it('todos los textos de la interfaz tienen traducción al inglés', () => {
    const keys = usedKeys();
    expect(keys.length).toBeGreaterThan(250);
    expect(keys.filter((k) => !(k in EN))).toEqual([]);
  });

  it('las traducciones conservan los huecos {0}, {1}…', () => {
    for (const [es, en] of Object.entries(EN)) {
      const holes = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join();
      expect(holes(en), es).toBe(holes(es));
    }
  });

  it('traduce y rellena los huecos', () => {
    expect(t('Imagen cargada ({0}×{1}).', 800, 400)).toBe('Imagen cargada (800×400).');
    setLang('en', false);
    expect(t('Imagen cargada ({0}×{1}).', 800, 400)).toBe('Image loaded (800×400).');
    expect(t('Texto sin traducir')).toBe('Texto sin traducir');
  });

  it('números y duraciones en el formato de cada idioma', () => {
    expect(formatNumber(12345.6, 1)).toBe('12.345,6');
    expect(formatDuration(1)).toBe('1,0 día');
    expect(formatDuration(3)).toBe('3,0 días');
    setLang('en', false);
    expect(formatNumber(12345.6, 1)).toBe('12,345.6');
    expect(formatDuration(1)).toBe('1.0 day');
    expect(formatDuration(3)).toBe('3.0 days');
    expect(formatDuration(240)).toBe('8.0 months');
  });

  it('los nombres por defecto cambian de idioma; los del usuario no', () => {
    expect(translateDefault('Mi mundo', 'es', 'en')).toBe('My world');
    expect(translateDefault('Rutas', 'es', 'en')).toBe('Routes');
    expect(translateDefault('Routes', 'en', 'es')).toBe('Rutas');
    expect(translateDefault('Reinos del Norte', 'es', 'en')).toBe('Reinos del Norte');
  });
});
