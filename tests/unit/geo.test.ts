import { describe, expect, it } from 'vitest';
import {
  catmullRom,
  densify,
  distToSegment,
  haversine,
  latLonToUV,
  pathLength,
  pointAlong,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
  samplePath,
  sphereToUV,
  unwrapNear,
  uvDistance,
  uvToLatLon,
  uvToSphere,
  wrapU,
} from '../../src/geo';

const R = 6371;

describe('coordinate conversion', () => {
  it('maps UV corners and centre to lat/lon', () => {
    expect(uvToLatLon({ u: 0.5, v: 0.5 })).toEqual({ lat: 0, lon: 0 });
    expect(uvToLatLon({ u: 0, v: 0 })).toEqual({ lat: 90, lon: -180 });
    expect(uvToLatLon({ u: 1, v: 1 })).toEqual({ lat: -90, lon: 180 });
  });

  it('round-trips lat/lon ↔ UV', () => {
    for (const ll of [{ lat: 40.4, lon: -3.7 }, { lat: -33.9, lon: 151.2 }, { lat: 0, lon: 179.9 }]) {
      const back = uvToLatLon(latLonToUV(ll));
      expect(back.lat).toBeCloseTo(ll.lat, 10);
      expect(back.lon).toBeCloseTo(ll.lon, 10);
    }
  });

  it('wraps and unwraps longitudes', () => {
    expect(wrapU(1.25)).toBeCloseTo(0.25);
    expect(wrapU(-0.25)).toBeCloseTo(0.75);
    expect(unwrapNear({ u: 0.95, v: 0.5 }, { u: 0.05, v: 0.5 }).u).toBeCloseTo(1.05);
    expect(unwrapNear({ u: 0.05, v: 0.5 }, { u: 0.95, v: 0.5 }).u).toBeCloseTo(-0.05);
    expect(unwrapNear({ u: 0.4, v: 0.5 }, { u: 0.6, v: 0.5 }).u).toBeCloseTo(0.6);
  });

  it('round-trips UV ↔ unit sphere (three.js SphereGeometry convention)', () => {
    for (const p of [{ u: 0.1, v: 0.3 }, { u: 0.5, v: 0.5 }, { u: 0.9, v: 0.8 }]) {
      const s = uvToSphere(p);
      expect(Math.hypot(s.x, s.y, s.z)).toBeCloseTo(1, 10);
      const back = sphereToUV(s.x, s.y, s.z);
      expect(back.u).toBeCloseTo(p.u, 10);
      expect(back.v).toBeCloseTo(p.v, 10);
    }
    expect(uvToSphere({ u: 0.3, v: 0 }).y).toBeCloseTo(1);
  });
});

describe('distances', () => {
  it('computes known great-circle distances', () => {
    // Madrid → New York ≈ 5 770 km
    const d = haversine({ lat: 40.4168, lon: -3.7038 }, { lat: 40.7128, lon: -74.006 }, R);
    expect(d).toBeGreaterThan(5700);
    expect(d).toBeLessThan(5830);
    // Pole to pole = half the circumference
    expect(haversine({ lat: 90, lon: 0 }, { lat: -90, lon: 0 }, R)).toBeCloseTo(Math.PI * R, 6);
  });

  it('quarter of the equator', () => {
    expect(uvDistance({ u: 0.5, v: 0.5 }, { u: 0.75, v: 0.5 }, R)).toBeCloseTo((Math.PI * R) / 2, 6);
  });

  it('measures paths along what is drawn, scaling with the radius', () => {
    const pts = [{ u: 0.25, v: 0.5 }, { u: 0.5, v: 0.5 }, { u: 0.75, v: 0.5 }];
    expect(pathLength(pts, false, R)).toBeCloseTo(Math.PI * R, 3);
    expect(pathLength(pts, false, 2 * R)).toBeCloseTo(2 * Math.PI * R, 3);
  });

  it('a path across the antimeridian is short, not the whole world', () => {
    const across = [{ u: 0.98, v: 0.5 }, unwrapNear({ u: 0.98, v: 0.5 }, { u: 0.02, v: 0.5 })];
    expect(pathLength(across, false, R)).toBeCloseTo(0.04 * 2 * Math.PI * R, 3);
  });

  it('a curved route is at least as long as its straight chord', () => {
    const pts = [{ u: 0.4, v: 0.4 }, { u: 0.5, v: 0.6 }, { u: 0.6, v: 0.4 }];
    expect(pathLength(pts, true, R)).toBeGreaterThan(uvDistance(pts[0], pts[2], R));
  });
});

describe('splines and sampling', () => {
  it('Catmull-Rom passes through every control point', () => {
    const pts = [{ u: 0.1, v: 0.2 }, { u: 0.3, v: 0.5 }, { u: 0.5, v: 0.3 }, { u: 0.7, v: 0.6 }];
    const curve = catmullRom(pts, false, 8);
    expect(curve.length).toBe(3 * 8 + 1);
    pts.forEach((p, i) => {
      expect(curve[i * 8].u).toBeCloseTo(p.u);
      expect(curve[i * 8].v).toBeCloseTo(p.v);
    });
  });

  it('closed samples return to the start', () => {
    const pts = [{ u: 0.1, v: 0.1 }, { u: 0.2, v: 0.1 }, { u: 0.2, v: 0.2 }];
    for (const smooth of [false, true]) {
      const s = samplePath(pts, smooth, true);
      expect(s[s.length - 1]).toEqual(pts[0]);
    }
  });

  it('densify keeps endpoints and limits step size', () => {
    const d = densify([{ u: 0, v: 0 }, { u: 0.1, v: 0 }], 0.01);
    expect(d[0]).toEqual({ u: 0, v: 0 });
    expect(d[d.length - 1].u).toBeCloseTo(0.1);
    expect(d.length).toBe(11);
  });

  it('pointAlong finds the midpoint', () => {
    const { p } = pointAlong([{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }], 0.5);
    expect(p.u).toBeCloseTo(1);
    expect(p.v).toBeCloseTo(0);
  });
});

describe('areas and polygons', () => {
  it('northern hemisphere is half the planet surface', () => {
    const hemi = [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 0.5 }, { u: 0, v: 0.5 }];
    expect(polygonArea(hemi, R)).toBeCloseTo(2 * Math.PI * R * R, 0);
  });

  it('a lat/lon box matches the analytic formula', () => {
    // 10°×10° box at the equator: R² Δλ (sin φ2 − sin φ1)
    const box = [{ u: 0.5, v: 0.5 }, { u: 0.5 + 10 / 360, v: 0.5 }, { u: 0.5 + 10 / 360, v: 0.5 - 10 / 180 }, { u: 0.5, v: 0.5 - 10 / 180 }];
    const expected = R * R * ((10 * Math.PI) / 180) * Math.sin((10 * Math.PI) / 180);
    expect(polygonArea(box, R)).toBeCloseTo(expected, 3);
  });

  it('area does not depend on vertex order and scales with R²', () => {
    const tri = [{ u: 0.3, v: 0.3 }, { u: 0.4, v: 0.35 }, { u: 0.32, v: 0.45 }];
    expect(polygonArea([...tri].reverse(), R)).toBeCloseTo(polygonArea(tri, R), 6);
    expect(polygonArea(tri, 2 * R)).toBeCloseTo(4 * polygonArea(tri, R), 3);
  });

  it('point in polygon and centroid', () => {
    const sq = [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }, { u: 0, v: 1 }];
    expect(pointInPolygon({ u: 0.5, v: 0.5 }, sq)).toBe(true);
    expect(pointInPolygon({ u: 1.5, v: 0.5 }, sq)).toBe(false);
    const c = polygonCentroid(sq);
    expect(c.u).toBeCloseTo(0.5);
    expect(c.v).toBeCloseTo(0.5);
  });

  it('distance from a point to a segment', () => {
    expect(distToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(5);
    expect(distToSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(5);
  });
});
