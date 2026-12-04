import { describe, expect, it } from 'vitest';
import { arcBox, arcLayout, pathTextLayout } from '../../src/render';

describe('texto en arco', () => {
  it('sin curva, las letras van en línea y sin girar', () => {
    const at = arcLayout([10, 10, 10], 0, 0);
    expect(at.map((p) => [p.x, p.y, p.angle])).toEqual([[-10, 0, 0], [0, 0, 0], [10, 0, 0]]);
  });

  it('curva positiva: arco hacia arriba, los extremos bajan y giran hacia fuera', () => {
    const at = arcLayout([10, 10, 10, 10, 10], 0, 50);
    expect(at[2].y).toBeCloseTo(0);
    expect(at[0].y).toBeGreaterThan(0);
    expect(at[4].y).toBeCloseTo(at[0].y);
    expect(at[0].angle).toBeLessThan(0);
    expect(at[4].angle).toBeGreaterThan(0);
    // The letters keep their spacing along the arc.
    const d = Math.hypot(at[1].x - at[0].x, at[1].y - at[0].y);
    expect(d).toBeGreaterThan(9.5);
    expect(d).toBeLessThan(10);
  });

  it('curva negativa: arco hacia abajo', () => {
    const at = arcLayout([10, 10, 10], 0, -50);
    expect(at[0].y).toBeLessThan(0);
    expect(at[0].angle).toBeGreaterThan(0);
  });

  it('la caja crece hacia donde se dobla', () => {
    const flat = arcBox(100, 20, 0);
    const up = arcBox(100, 20, 100);
    const down = arcBox(100, 20, -100);
    expect(flat.half).toBe(50);
    expect(up.bottom).toBeGreaterThan(flat.bottom + 20);
    expect(up.top).toBe(flat.top);
    expect(down.top).toBeLessThan(flat.top - 20);
    // Half a circle of length 100 is about 64 wide.
    expect(up.half).toBeLessThan(45);
  });
});

describe('texto siguiendo una línea', () => {
  it('centrado en la línea, por encima y en el sentido de lectura', () => {
    const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    const round = (ps: Array<{ x: number; y: number }>) => ps.map((p) => [Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6]);
    const at = pathTextLayout(line, [10, 10], 5)!;
    expect(round(at)).toEqual([[45, -5], [55, -5]]);
    // Drawn right to left, the text is still upright and above it.
    const back = pathTextLayout([...line].reverse(), [10, 10], 5)!;
    expect(round(back)).toEqual([[45, -5], [55, -5]]);
  });

  it('las letras giran con la línea', () => {
    const at = pathTextLayout([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 50 }], [10, 10, 10, 10, 10, 10], 0)!;
    expect(at[0].angle).toBeCloseTo(0);
    expect(at[5].angle).toBeCloseTo(Math.PI / 4);
  });

  it('una línea sin longitud no tiene sitio para el texto', () => {
    expect(pathTextLayout([{ x: 1, y: 1 }, { x: 1, y: 1 }], [10], 0)).toBeNull();
  });
});
