import { describe, expect, it } from 'vitest';
import { fitFov } from '../../src/views/globe';

describe('campo de visión del globo', () => {
  it('en vistas anchas, 35° de arriba abajo', () => {
    expect(fitFov(1)).toBe(35);
    expect(fitFov(2.4)).toBe(35);
  });

  it('en vistas altas, los 35° pasan a ser de lado a lado', () => {
    for (const aspect of [0.45, 0.6, 0.9]) {
      const v = (fitFov(aspect) / 2) * (Math.PI / 180);
      const across = (2 * Math.atan(Math.tan(v) * aspect) * 180) / Math.PI;
      expect(across).toBeCloseTo(35, 6);
    }
  });
});
