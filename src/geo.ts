/**
 * Geometry on an equirectangular map.
 *
 * Every map position is stored as UV: u in [0,1) runs west → east (longitude -180° → 180°)
 * and v in [0,1] runs north → south (latitude 90° → -90°). Paths may use u values outside
 * [0,1) so that they can cross the antimeridian without jumping across the whole map.
 */

export interface UV {
  u: number;
  v: number;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export const DEG = Math.PI / 180;

export function uvToLatLon(p: UV): LatLon {
  return { lat: 90 - p.v * 180, lon: p.u * 360 - 180 };
}

export function latLonToUV(p: LatLon): UV {
  return { u: (p.lon + 180) / 360, v: (90 - p.lat) / 180 };
}

export function clampV(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** Wraps u into [0, 1). */
export function wrapU(u: number): number {
  return ((u % 1) + 1) % 1;
}

/** Shifts p horizontally by whole turns so it is the closest copy to `prev` (|Δu| ≤ 0.5). */
export function unwrapNear(prev: UV, p: UV): UV {
  const k = Math.round(prev.u - p.u);
  return { u: p.u + k, v: p.v };
}

/** Great-circle distance in km between two lat/lon points. */
export function haversine(a: LatLon, b: LatLon, radiusKm: number): number {
  const dLat = (b.lat - a.lat) * DEG;
  const dLon = (b.lon - a.lon) * DEG;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * DEG) * Math.cos(b.lat * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * radiusKm * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function uvDistance(a: UV, b: UV, radiusKm: number): number {
  return haversine(uvToLatLon(a), uvToLatLon(b), radiusKm);
}

/** Catmull-Rom spline through every control point (uniform parametrisation). */
export function catmullRom(points: UV[], closed: boolean, segments = 16): UV[] {
  const n = points.length;
  if (n < 3) return closed && n > 0 ? [...points, points[0]] : points.slice();
  const out: UV[] = [];
  const get = (i: number): UV => {
    if (closed) return points[((i % n) + n) % n];
    return points[Math.max(0, Math.min(n - 1, i))];
  };
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    for (let s = 0; s < segments; s++) {
      const t = s / segments;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ u: f(p0.u, p1.u, p2.u, p3.u), v: clampV(f(p0.v, p1.v, p2.v, p3.v)) });
    }
  }
  out.push(closed ? { ...points[0] } : { ...points[n - 1] });
  return out;
}

/** The polyline that is actually drawn for a path (closed paths repeat their first point). */
export function samplePath(points: UV[], smooth: boolean, closed: boolean): UV[] {
  if (points.length === 0) return [];
  if (smooth && points.length >= 3) return catmullRom(points, closed, 16);
  const out = points.map((p) => ({ ...p }));
  if (closed && points.length > 1) out.push({ ...points[0] });
  return out;
}

/** Splits every segment into straight sub-segments of at most `maxStep` in UV space. */
export function densify(points: UV[], maxStep = 0.002): UV[] {
  if (points.length < 2) return points.slice();
  const out: UV[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.u - a.u, b.v - a.v) / maxStep));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push({ u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
    }
  }
  return out;
}

/** Length in km of a path as it is drawn on the map (straight lines on the flat map). */
export function polylineLength(samples: UV[], radiusKm: number): number {
  const dense = densify(samples);
  let total = 0;
  for (let i = 1; i < dense.length; i++) total += uvDistance(dense[i - 1], dense[i], radiusKm);
  return total;
}

export function pathLength(points: UV[], smooth: boolean, radiusKm: number, closed = false): number {
  return polylineLength(samplePath(points, smooth, closed), radiusKm);
}

/**
 * Surface area (km²) enclosed by a polygon whose edges are straight lines on the
 * equirectangular map. Exact, via Green's theorem: A = R² |∮ sin(φ) dλ|.
 */
export function polygonArea(points: UV[], radiusKm: number, smooth = false): number {
  const ring = samplePath(points, smooth, true);
  if (ring.length < 4) return 0;
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    const a = uvToLatLon(ring[i - 1]);
    const b = uvToLatLon(ring[i]);
    const lat1 = a.lat * DEG;
    const lat2 = b.lat * DEG;
    const dLon = (b.lon - a.lon) * DEG;
    const dLat = lat2 - lat1;
    if (Math.abs(dLat) < 1e-12) sum += dLon * Math.sin(lat1);
    else sum += (dLon * (Math.cos(lat1) - Math.cos(lat2))) / dLat;
  }
  return Math.abs(sum) * radiusKm * radiusKm;
}

/** Point along a polyline at fraction t (0..1) of its UV length, plus the local direction angle. */
export function pointAlong(samples: UV[], t: number): { p: UV; angle: number } {
  if (samples.length === 0) return { p: { u: 0, v: 0 }, angle: 0 };
  if (samples.length === 1) return { p: samples[0], angle: 0 };
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < samples.length; i++) {
    const l = Math.hypot(samples[i].u - samples[i - 1].u, samples[i].v - samples[i - 1].v);
    lens.push(l);
    total += l;
  }
  let target = total * Math.min(1, Math.max(0, t));
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const a = samples[i];
      const b = samples[i + 1];
      const f = lens[i] === 0 ? 0 : Math.min(1, target / lens[i]);
      return {
        p: { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f },
        angle: Math.atan2(b.v - a.v, b.u - a.u),
      };
    }
    target -= lens[i];
  }
  return { p: samples[samples.length - 1], angle: 0 };
}

/** Planar centroid of a polygon in UV space (falls back to the vertex mean). */
export function polygonCentroid(points: UV[]): UV {
  const n = points.length;
  if (n === 0) return { u: 0, v: 0 };
  let a = 0;
  let cu = 0;
  let cv = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const q = points[(i + 1) % n];
    const cross = p.u * q.v - q.u * p.v;
    a += cross;
    cu += (p.u + q.u) * cross;
    cv += (p.v + q.v) * cross;
  }
  if (Math.abs(a) < 1e-12) {
    return {
      u: points.reduce((s, p) => s + p.u, 0) / n,
      v: points.reduce((s, p) => s + p.v, 0) / n,
    };
  }
  return { u: cu / (3 * a), v: cv / (3 * a) };
}

export function pointInPolygon(p: UV, poly: UV[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.v > p.v !== b.v > p.v && p.u < ((b.u - a.u) * (p.v - a.v)) / (b.v - a.v) + a.u) inside = !inside;
  }
  return inside;
}

export interface XY {
  x: number;
  y: number;
}

export function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Converts a UV on the unit sphere used by three.js' SphereGeometry. */
export function uvToSphere(p: UV): { x: number; y: number; z: number } {
  const phi = p.u * 2 * Math.PI;
  const theta = p.v * Math.PI;
  return { x: -Math.cos(phi) * Math.sin(theta), y: Math.cos(theta), z: Math.sin(phi) * Math.sin(theta) };
}

export function sphereToUV(x: number, y: number, z: number): UV {
  const r = Math.hypot(x, y, z) || 1;
  const theta = Math.acos(Math.max(-1, Math.min(1, y / r)));
  let phi = Math.atan2(z, -x);
  if (phi < 0) phi += 2 * Math.PI;
  return { u: phi / (2 * Math.PI), v: theta / Math.PI };
}
