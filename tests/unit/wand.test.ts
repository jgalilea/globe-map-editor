import { describe, expect, it } from 'vitest';
import { emptyColumn, fillHoles, floodFill, maskArea, simplify, simplifyRing, traceOutline, wandRegion, type Pixels } from '../../src/wand';
import { polygonArea } from '../../src/geo';

/** Image of `w`×`h` where `inside(x, y)` pixels are land (green) and the rest sea (blue). */
function image(w: number, h: number, inside: (x: number, y: number) => boolean): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const land = inside(x, y);
      data[i] = land ? 60 : 20;
      data[i + 1] = land ? 160 : 60;
      data[i + 2] = land ? 60 : 140;
      data[i + 3] = 255;
    }
  return { data, width: w, height: h };
}

function ringArea(pts: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

describe('flood fill', () => {
  it('selects the connected area of similar colour', () => {
    const img = image(40, 20, (x, y) => x >= 10 && x < 20 && y >= 5 && y < 15);
    const mask = floodFill(img, 12, 8, 20);
    expect(maskArea(mask)).toBe(100);
    expect(maskArea(floodFill(img, 0, 0, 20))).toBe(800 - 100);
  });

  it('wraps across the left/right edge', () => {
    const img = image(40, 20, (x, y) => (x < 3 || x >= 37) && y >= 5 && y < 10);
    expect(maskArea(floodFill(img, 1, 6, 20))).toBe(6 * 5);
  });

  it('tolerance controls how far colours may differ', () => {
    const img = image(10, 10, (x) => x >= 5);
    expect(maskArea(floodFill(img, 0, 0, 255))).toBe(100);
    expect(maskArea(floodFill(img, 0, 0, 10))).toBe(50);
  });
});

describe('outline tracing', () => {
  it('a rectangle gives its 4 corners and exact area', () => {
    const w = 20;
    const h = 10;
    const mask = new Uint8Array(w * h);
    for (let y = 2; y < 7; y++) for (let x = 3; x < 11; x++) mask[y * w + x] = 1;
    const out = traceOutline(mask, w, h);
    expect(out).toHaveLength(4);
    expect(out).toContainEqual([3, 2]);
    expect(out).toContainEqual([11, 7]);
    expect(ringArea(out)).toBe(8 * 5);
  });

  it('an L shape keeps its area', () => {
    const w = 10;
    const h = 10;
    const mask = new Uint8Array(w * h);
    for (let y = 1; y < 8; y++) mask[y * w + 2] = mask[y * w + 3] = 1;
    for (let x = 2; x < 8; x++) mask[7 * w + x] = mask[6 * w + x] = 1;
    const out = traceOutline(mask, w, h);
    expect(ringArea(out)).toBe(maskArea(mask));
    expect(out).toHaveLength(6);
  });

  it('a single pixel is a unit square', () => {
    const mask = new Uint8Array(9);
    mask[4] = 1;
    expect(ringArea(traceOutline(mask, 3, 3))).toBe(1);
  });

  it('fills holes such as lakes', () => {
    const w = 10;
    const h = 10;
    const mask = new Uint8Array(w * h);
    for (let y = 2; y < 8; y++) for (let x = 2; x < 8; x++) mask[y * w + x] = 1;
    mask[5 * w + 5] = 0;
    expect(maskArea(fillHoles(mask, w, h))).toBe(36);
  });

  it('finds an empty meridian to cut at', () => {
    const w = 6;
    const mask = new Uint8Array(w * 2);
    mask[0] = mask[1] = mask[5] = 1;
    expect(emptyColumn(mask, w, 2)).toBe(2);
    mask.fill(1);
    expect(emptyColumn(mask, w, 2)).toBe(-1);
  });
});

describe('simplification', () => {
  it('drops collinear points but keeps corners', () => {
    const line: Array<[number, number]> = [[0, 0], [1, 0.01], [2, 0], [3, 0], [3, 3]];
    expect(simplify(line, 0.1)).toEqual([[0, 0], [3, 0], [3, 3]]);
  });

  it('simplifies a dense circle to fewer points with similar area', () => {
    const ring: Array<[number, number]> = [];
    for (let i = 0; i < 360; i++) ring.push([50 + 30 * Math.cos((i * Math.PI) / 180), 50 + 30 * Math.sin((i * Math.PI) / 180)]);
    const s = simplifyRing(ring, 0.5);
    expect(s.length).toBeLessThan(60);
    expect(ringArea(s) / ringArea(ring)).toBeGreaterThan(0.97);
  });
});

describe('wandRegion', () => {
  it('turns a painted continent into a region with the right area', () => {
    const w = 360;
    const h = 180;
    // 40°×20° box from lon 0 to 40, lat 0 to 20.
    const img = image(w, h, (x, y) => x >= 180 && x < 220 && y >= 70 && y < 90);
    const res = wandRegion(img, { u: 200 / w, v: 80 / h }, { tolerance: 30, detail: 1, fillHoles: true })!;
    expect(res.points.length).toBe(4);
    const R = 6371;
    const expected = R * R * ((40 * Math.PI) / 180) * Math.sin((20 * Math.PI) / 180);
    expect(polygonArea(res.points, R)).toBeCloseTo(expected, -2);
  });

  it('keeps a continent that crosses the antimeridian in one piece', () => {
    const w = 360;
    const h = 180;
    const img = image(w, h, (x, y) => (x >= 350 || x < 10) && y >= 80 && y < 100);
    const res = wandRegion(img, { u: 0.01, v: 0.5 }, { tolerance: 30, detail: 1, fillHoles: true })!;
    const us = res.points.map((p) => p.u);
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(20 / 360, 5);
    expect(res.points[0].u).toBeGreaterThanOrEqual(0);
    expect(res.points[0].u).toBeLessThan(1);
  });

  it('caps the number of vertices', () => {
    const w = 400;
    const h = 200;
    const img = image(w, h, (x, y) => Math.hypot(x - 200, y - 100) < 60 + 8 * Math.sin(x * 0.9) * Math.cos(y * 0.7));
    const res = wandRegion(img, { u: 0.5, v: 0.5 }, { tolerance: 30, detail: 0.5, fillHoles: true, maxPoints: 50 })!;
    expect(res.points.length).toBeLessThanOrEqual(50);
  });
});
