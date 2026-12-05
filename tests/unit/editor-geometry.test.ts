import { describe, expect, it } from 'vitest';
import { groupCentre, itemsBounds, moveItem } from '../../src/editor/geometry';
import { traceBetween, type Snap } from '../../src/editor/snap';
import { newLabel, newRegion, newRoute } from '../../src/model';

const snap = (id: string, index: number, t: number, at: { u: number; v: number }): Snap => ({ id, index, t, at, screen: { x: 0, y: 0 } });

describe('imán: seguir un borde entre dos puntos pegados', () => {
  it('en una ruta, los vértices de en medio en el orden del dibujo', () => {
    const r = newRoute([0, 1, 2, 3, 4].map((i) => ({ u: 0.1 + i * 0.05, v: 0.5 })));
    const between = traceBetween(r, snap(r.id, 0, 0.5, { u: 0.125, v: 0.5 }), snap(r.id, 3, 0, r.points[3]));
    expect(between.map((p) => +p.u.toFixed(6))).toEqual([0.15, 0.2]);
    // Al revés, también.
    const back = traceBetween(r, snap(r.id, 3, 0, r.points[3]), snap(r.id, 0, 0.5, { u: 0.125, v: 0.5 }));
    expect(back.map((p) => +p.u.toFixed(6))).toEqual([0.2, 0.15]);
  });

  it('en una región, por el lado más corto', () => {
    // Un cuadrado con un vértice extra en cada lado: 8 vértices.
    const sq = [
      { u: 0.1, v: 0.1 }, { u: 0.2, v: 0.1 }, { u: 0.3, v: 0.1 }, { u: 0.3, v: 0.2 },
      { u: 0.3, v: 0.3 }, { u: 0.2, v: 0.3 }, { u: 0.1, v: 0.3 }, { u: 0.1, v: 0.2 },
    ];
    const reg = newRegion(sq);
    // Del 1 al 7 es más corto pasando por el 0 que por 2…6.
    const path = traceBetween(reg, snap(reg.id, 1, 0, sq[1]), snap(reg.id, 7, 0, sq[7]));
    expect(path).toEqual([sq[0]]);
  });

  it('nada si son el mismo punto o de otro elemento', () => {
    const r = newRoute([{ u: 0.1, v: 0.5 }, { u: 0.2, v: 0.5 }, { u: 0.3, v: 0.5 }]);
    expect(traceBetween(r, snap(r.id, 1, 0, r.points[1]), snap(r.id, 1, 0, r.points[1]))).toEqual([]);
    expect(traceBetween(r, snap(r.id, 0, 0, r.points[0]), snap('otro', 2, 0, r.points[2]))).toEqual([]);
  });
});

describe('mover elementos y su caja', () => {
  it('mover una ruta deja su primer punto dentro del mapa y no se sale por arriba', () => {
    const r = newRoute([{ u: 0.95, v: 0.02 }, { u: 1.05, v: 0.1 }]);
    moveItem(r, 0.1, -0.1);
    expect(r.points[0].u).toBeCloseTo(0.05);
    expect(r.points[1].u).toBeCloseTo(0.15);
    expect(r.points[0].v).toBe(0);
  });

  it('un nombre da la vuelta al mapa', () => {
    const l = newLabel(0.98, 0.5);
    moveItem(l, 0.05, 0);
    expect(l.u).toBeCloseTo(0.03);
  });

  it('la caja de varios elementos cruza el antimeridiano sin dar la vuelta entera', () => {
    const items = [newLabel(0.98, 0.4), newLabel(0.02, 0.6)];
    const b = itemsBounds(items)!;
    expect(b.u1 - b.u0).toBeCloseTo(0.04);
    expect([b.v0, b.v1]).toEqual([0.4, 0.6]);
    expect(groupCentre(items).u).toBeCloseTo(1);
    expect(itemsBounds([])).toBeNull();
  });
});
