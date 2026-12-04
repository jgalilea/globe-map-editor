import { describe, expect, it } from 'vitest';
import { hexToHsv, hsvToHex, parseHex } from '../../src/color-picker';

describe('selector de color', () => {
  it('convierte de hex a HSV y vuelve sin perder el color', () => {
    for (const c of ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#2e7dd7', '#c9a227', '#6b4f12', '#7b5cd6']) {
      expect(hsvToHex(hexToHsv(c))).toBe(c);
    }
  });

  it('da los valores esperados de tono, saturación y brillo', () => {
    expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 });
    expect(hexToHsv('#00ff00').h).toBeCloseTo(120);
    expect(hexToHsv('#808080')).toMatchObject({ s: 0 });
  });

  it('acepta códigos de 3 o 6 cifras, con o sin #', () => {
    expect(parseHex('#ABC')).toBe('#aabbcc');
    expect(parseHex('2e7dd7')).toBe('#2e7dd7');
    expect(parseHex(' #2E7DD7 ')).toBe('#2e7dd7');
    expect(parseHex('#12')).toBeNull();
    expect(parseHex('verde')).toBeNull();
  });
});
