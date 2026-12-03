import { describe, expect, it } from 'vitest';
import { BASIC_FONTS, GOOGLE_FONT_GROUPS, cleanFamily, googleFamily, googleFontCssUrl, googleFontValue } from '../../src/fonts';
import { ALL_MARKERS, svgPaths } from '../../src/map-icons';
import { MARKERS, parseProject } from '../../src/model';
import type { LabelItem } from '../../src/model';

describe('fuentes de Google', () => {
  it('guarda la fuente como lista CSS y la reconoce', () => {
    expect(googleFontValue('Cinzel')).toBe('"Cinzel", serif');
    expect(googleFontValue('Orbitron')).toBe('"Orbitron", sans-serif');
    expect(googleFamily('"Cinzel", serif')).toBe('Cinzel');
    expect(googleFamily('"Lobster", serif')).toBe('Lobster');
    for (const f of BASIC_FONTS) expect(googleFamily(f.value)).toBeNull();
    for (const g of GOOGLE_FONT_GROUPS) for (const fam of g.families) expect(googleFamily(googleFontValue(fam))).toBe(fam);
  });

  it('solo acepta nombres de familia seguros', () => {
    expect(cleanFamily('  Exo   2 ')).toBe('Exo 2');
    expect(cleanFamily('Bad"; color:red')).toBeNull();
    expect(cleanFamily('x</style>')).toBeNull();
    expect(cleanFamily('')).toBeNull();
    expect(googleFamily('"Bad;x", serif')).toBeNull();
  });

  it('construye la URL de Google Fonts', () => {
    expect(googleFontCssUrl('Exo 2')).toBe('https://fonts.googleapis.com/css2?family=Exo+2:ital,wght@0,400;0,700;1,400;1,700&display=swap');
    expect(googleFontCssUrl('Exo 2', false)).toBe('https://fonts.googleapis.com/css2?family=Exo+2&display=swap');
  });
});

describe('símbolos de los nombres', () => {
  it('todos los símbolos del menú existen en el modelo y se conservan al guardar', () => {
    expect(ALL_MARKERS.map((m) => m.id).sort()).toEqual([...MARKERS].sort());
    for (const id of MARKERS) {
      const p = parseProject({ layers: [{ type: 'labels', items: [{ kind: 'label', text: 'x', marker: id }] }] });
      expect((p.layers[0].items[0] as LabelItem).marker).toBe(id);
    }
  });

  it('los iconos de Tabler tienen trazos (sin el recuadro invisible)', () => {
    const svg = '<svg><path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M12 9v12" /><path d="M9 6a3 3 0 1 0 6 0" /></svg>';
    expect(svgPaths(svg)).toEqual(['M12 9v12', 'M9 6a3 3 0 1 0 6 0']);
  });
});
