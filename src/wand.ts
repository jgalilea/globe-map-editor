/**
 * "Magic wand": builds a region that follows the borders drawn in the map image.
 * Flood-fills similar colours from a clicked pixel, traces the outline of the filled area
 * and simplifies it into an editable polygon.
 */
import type { UV } from './geo';

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Pixels connected to (sx, sy) whose colour is within `tolerance` (0–255, max channel
 * difference vs. the seed colour). Wraps horizontally, like the planet.
 */
export function floodFill(img: Pixels, sx: number, sy: number, tolerance: number): Uint8Array {
  const { data, width: w, height: h } = img;
  const mask = new Uint8Array(w * h);
  sx = ((Math.floor(sx) % w) + w) % w;
  sy = Math.min(h - 1, Math.max(0, Math.floor(sy)));
  const i0 = (sy * w + sx) * 4;
  const r0 = data[i0];
  const g0 = data[i0 + 1];
  const b0 = data[i0 + 2];
  const tol = Math.max(0, tolerance);
  const similar = (p: number) => {
    const i = p * 4;
    return Math.abs(data[i] - r0) <= tol && Math.abs(data[i + 1] - g0) <= tol && Math.abs(data[i + 2] - b0) <= tol;
  };
  const stack = [sy * w + sx];
  mask[sy * w + sx] = 1;
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w;
    const y = (p - x) / w;
    const ns = [y * w + ((x + 1) % w), y * w + ((x - 1 + w) % w)];
    if (y > 0) ns.push(p - w);
    if (y < h - 1) ns.push(p + w);
    for (const n of ns) {
      if (!mask[n] && similar(n)) {
        mask[n] = 1;
        stack.push(n);
      }
    }
  }
  return mask;
}

/** Fills holes (lakes, text, small marks) inside the mask: keeps only the outer shape. */
export function fillHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  // Background reachable from the top/bottom rows stays background; everything else is filled.
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (p: number) => {
    if (!mask[p] && !outside[p]) {
      outside[p] = 1;
      stack.push(p);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) seed(p - 1);
    if (x < w - 1) seed(p + 1);
    if (y > 0) seed(p - w);
    if (y < h - 1) seed(p + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

/** Number of set pixels. */
export function maskArea(mask: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < mask.length; i++) n += mask[i];
  return n;
}

/**
 * Column where the mask is empty, so the shape can be "cut" there and traced without
 * crossing the image edge. Returns -1 when every column has pixels (e.g. a belt round the world).
 */
export function emptyColumn(mask: Uint8Array, w: number, h: number): number {
  let best = -1;
  for (let x = 0; x < w; x++) {
    let empty = true;
    for (let y = 0; y < h && empty; y++) if (mask[y * w + x]) empty = false;
    if (empty) {
      best = x;
      break;
    }
  }
  return best;
}

/** Rotates the mask horizontally so column `x0` becomes column 0. */
export function rotateMask(mask: Uint8Array, w: number, h: number, x0: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = mask[y * w + ((x + x0) % w)];
  return out;
}

/**
 * Outer boundary of the shape that contains the first set pixel (raster order), traced on
 * pixel corners so a filled w×h rectangle gives exactly its 4 corners' outline.
 * Returns the outline as corner coordinates (x in [0, w], y in [0, h]).
 */
export function traceOutline(mask: Uint8Array, w: number, h: number): Array<[number, number]> {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  let start = -1;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      start = i;
      break;
    }
  }
  if (start < 0) return [];
  const sx = start % w;
  const sy = (start - sx) / w;
  // Walk along pixel edges keeping the shape on the right (clockwise in screen coordinates).
  // Directions: 0 = right, 1 = down, 2 = left, 3 = up.
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  let x = sx;
  let y = sy;
  let dir = 0;
  const pts: Array<[number, number]> = [[x, y]];
  const limit = 4 * (w + 1) * (h + 1);
  for (let step = 0; step < limit; step++) {
    // Pixels ahead-left and ahead-right of the current corner, for the current direction.
    const cell = (d: number): [number, number, number, number] => {
      // returns [leftX, leftY, rightX, rightY] pixels ahead of corner (x, y) going in d.
      switch (d) {
        case 0:
          return [x, y - 1, x, y];
        case 1:
          return [x, y, x - 1, y];
        case 2:
          return [x - 1, y, x - 1, y - 1];
        default:
          return [x - 1, y - 1, x, y - 1];
      }
    };
    const [lx, ly, rx, ry] = cell(dir);
    const left = at(lx, ly);
    const right = at(rx, ry);
    if (left) dir = (dir + 3) % 4; // turn left
    else if (!right) dir = (dir + 1) % 4; // turn right
    else {
      x += DX[dir];
      y += DY[dir];
      if (x === sx && y === sy) break;
      const last = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      // Merge collinear steps.
      if (prev && (prev[0] === last[0]) === (last[0] === x) && (prev[1] === last[1]) === (last[1] === y)) pts[pts.length - 1] = [x, y];
      else pts.push([x, y]);
    }
  }
  // Drop vertices in the middle of a straight run (the walk can leave one next to the start).
  return pts.filter((p, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length];
    const b = pts[(i + 1) % pts.length];
    return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
  });
}

function perpDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
}

/** Douglas–Peucker simplification of an open polyline. */
export function simplify(points: Array<[number, number]>, epsilon: number): Array<[number, number]> {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let max = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = perpDist(points[i], points[a], points[b]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (idx >= 0 && max > epsilon) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Simplifies a closed ring by splitting it at the point farthest from the first one. */
export function simplifyRing(ring: Array<[number, number]>, epsilon: number): Array<[number, number]> {
  if (ring.length < 4) return ring.slice();
  let far = 0;
  let max = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > max) {
      max = d;
      far = i;
    }
  }
  const a = simplify(ring.slice(0, far + 1), epsilon);
  const b = simplify([...ring.slice(far), ring[0]], epsilon);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

export interface WandOptions {
  /** Colour tolerance 0–255. */
  tolerance: number;
  /** Simplification in image pixels (higher = fewer vertices). */
  detail: number;
  /** Ignore holes such as lakes and text. */
  fillHoles: boolean;
  maxPoints?: number;
}

/** What the wand starts with (and what its reset button goes back to). */
export const DEFAULT_WAND: Readonly<WandOptions> = { tolerance: 50, detail: 3, fillHoles: true, maxPoints: 200 };

export interface WandResult {
  points: UV[];
  /** Fraction of the map surface (in pixels) that was selected. */
  coverage: number;
}

/** From a click (UV) on the image to a simplified region outline (UV, may extend past u = 1). */
export function wandRegion(img: Pixels, at: UV, opts: WandOptions): WandResult | null {
  const { width: w, height: h } = img;
  const sx = Math.floor((((at.u % 1) + 1) % 1) * w);
  const sy = Math.floor(Math.min(0.9999, Math.max(0, at.v)) * h);
  let mask = floodFill(img, sx, sy, opts.tolerance);
  const coverage = maskArea(mask) / (w * h);
  // Cut the planet at an empty meridian so shapes crossing the image edge stay whole.
  const cut = emptyColumn(mask, w, h);
  const shift = cut > 0 ? cut : 0;
  if (shift) mask = rotateMask(mask, w, h, shift);
  if (opts.fillHoles) mask = fillHoles(mask, w, h);
  const outline = traceOutline(mask, w, h);
  if (outline.length < 3) return null;
  let eps = Math.max(0.5, opts.detail);
  let simple = simplifyRing(outline, eps);
  const maxPoints = opts.maxPoints ?? 400;
  while (simple.length > maxPoints) {
    eps *= 1.5;
    simple = simplifyRing(outline, eps);
  }
  if (simple.length < 3) return null;
  const points = simple.map(([x, y]) => ({ u: (x + shift) / w, v: y / h }));
  // Keep the first vertex inside [0, 1) like other paths.
  const k = Math.floor(points[0].u);
  if (k) for (const p of points) p.u -= k;
  return { points, coverage };
}
