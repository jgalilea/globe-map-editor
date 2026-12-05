/**
 * The magnet: new and dragged points stick to the vertices and edges of other routes and
 * regions, and two points in a row on the same border follow it between them.
 */
import type { UV, XY } from '../geo';
import { unwrapNear } from '../geo';
import type { Layer, RegionItem, RouteItem } from '../model';
import type { MapView } from '../views/types';

/**
 * A point of another route or region that a new or dragged point sticks to: vertex `index`
 * (t = 0) or the edge from `index` to the next vertex, `t` of the way along.
 */
export interface Snap {
  id: string;
  index: number;
  t: number;
  at: UV;
  /** Where it is on screen (for the marker). */
  screen: XY;
}

/** How close (screen pixels) a point must be to another item's vertex or edge to stick to it. */
const SNAP_R = 9;
const TOUCH_SNAP_R = 16;

/** Map pixels → screen pixels around a point (works for both views). */
export function screenScale(view: MapView, p: UV, mapWidth: number, copy = 0): number {
  const a = view.uvToScreen(p, p.u, copy);
  const q = { u: p.u, v: p.v < 0.5 ? p.v + 0.004 : p.v - 0.004 };
  const b = view.uvToScreen(q, p.u, copy);
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y) / (0.004 * (mapWidth / 2));
}

/**
 * The vertices of a route or region strictly between two points stuck to it, the shorter
 * way round for a region.
 */
export function traceBetween(item: RouteItem | RegionItem, a: Snap, b: Snap): UV[] {
  if (a.id !== item.id || b.id !== item.id) return [];
  const pts = item.points;
  const n = pts.length;
  const pa = a.index + a.t;
  const pb = b.index + b.t;
  if (Math.abs(pa - pb) < 1e-9) return [];
  const walk = (dir: 1 | -1): number[] => {
    const out: number[] = [];
    if (item.kind === 'route') {
      if ((pb - pa) * dir < 0) return [];
      for (let k = dir > 0 ? Math.floor(pa) + 1 : Math.ceil(pa) - 1; dir > 0 ? k < pb : k > pb; k += dir) out.push(k);
      return out;
    }
    const end = dir > 0 ? (pb > pa ? pb : pb + n) : pb < pa ? pb : pb - n;
    for (let k = dir > 0 ? Math.floor(pa) + 1 : Math.ceil(pa) - 1; dir > 0 ? k < end : k > end; k += dir) out.push(((k % n) + n) % n);
    return out;
  };
  const length = (idx: number[]) => {
    const path = [a.at, ...idx.map((k) => pts[k]), b.at];
    let sum = 0;
    for (let i = 1; i < path.length; i++) sum += Math.hypot(unwrapNear(path[i - 1], path[i]).u - path[i - 1].u, path[i].v - path[i - 1].v);
    return sum;
  };
  const fwd = walk(1);
  const bwd = walk(-1);
  const best = item.kind === 'route' ? (fwd.length ? fwd : bwd) : length(fwd) <= length(bwd) ? fwd : bwd;
  return best.map((k) => ({ ...pts[k] }));
}

export interface SnapOptions {
  /** A finger: more room to stick. */
  touch: boolean;
  /** Width in pixels of the whole map picture (sizes on screen are measured against it). */
  mapWidth: number;
  /** The map copy the pointer is measured on (see MapView.copies). */
  copy?: number;
  /** The item being dragged, which must not stick to itself. */
  excludeId?: string | null;
}

/**
 * The nearest vertex (or, failing that, edge) of a visible route or region within reach of
 * a screen position. Locked layers count: they are what one usually draws against.
 */
export function findSnap(view: MapView, pos: XY, layers: Layer[], o: SnapOptions): Snap | null {
  const R = o.touch ? TOUCH_SNAP_R : SNAP_R;
  let vertex: Snap | null = null;
  let vd = R;
  let edge: Snap | null = null;
  let ed = R * 0.8;
  // Only items whose box is within reach of the pointer are looked at closely (projecting
  // every point on every move was slow on the globe with large wand regions).
  const here = view.screenToUV(pos.x, pos.y);
  if (!here) return null;
  const k = screenScale(view, here, o.mapWidth, o.copy) || 1;
  const W = o.mapWidth;
  const reachV = (2 * R) / k / (W / 2);
  const reachU = (2 * R) / k / W / Math.max(0.05, Math.cos((here.v - 0.5) * Math.PI));
  const near = (pts: UV[]) => {
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    const ref = pts[0];
    for (const p of pts) {
      const u = unwrapNear(ref, p).u;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (p.v < v0) v0 = p.v;
      if (p.v > v1) v1 = p.v;
    }
    if (here.v < v0 - reachV || here.v > v1 + reachV) return false;
    const hu = unwrapNear({ u: (u0 + u1) / 2, v: here.v }, here).u;
    return u1 - u0 > 0.9 || (hu >= u0 - reachU && hu <= u1 + reachU);
  };
  // On the globe a straight edge on the map is curved on screen: test it in short pieces.
  const pieces = (a: UV, b: UV) => (view.kind === 'globe' ? Math.max(1, Math.ceil(Math.hypot(b.u - a.u, b.v - a.v) / 0.01)) : 1);
  for (const layer of layers) {
    if (!layer.visible || layer.type === 'labels') continue;
    for (const item of layer.items) {
      if (item.kind === 'label' || item.id === o.excludeId || !near(item.points)) continue;
      const pts = item.points;
      const n = pts.length;
      const ref = pts[0].u;
      const segs = item.kind === 'region' ? n : n - 1;
      for (const c of view.copies()) {
        const scr = (p: UV) => view.uvToScreen(p, ref, c);
        const onScreen = pts.map(scr);
        for (let i = 0; i < n; i++) {
          const s = onScreen[i];
          if (!s) continue;
          const d = Math.hypot(s.x - pos.x, s.y - pos.y);
          if (d < vd) {
            vd = d;
            vertex = { id: item.id, index: i, t: 0, at: { ...pts[i] }, screen: s };
          }
        }
        if (vertex) continue;
        for (let i = 0; i < segs; i++) {
          const a = pts[i];
          const b = unwrapNear(a, pts[(i + 1) % n]);
          const m = pieces(a, b);
          let prev = m === 1 ? onScreen[i] : scr(a);
          for (let j = 0; j < m; j++) {
            const t1 = (j + 1) / m;
            const next = m === 1 ? scr(pts[(i + 1) % n]) : scr({ u: a.u + (b.u - a.u) * t1, v: a.v + (b.v - a.v) * t1 });
            if (prev && next) {
              const dx = next.x - prev.x;
              const dy = next.y - prev.y;
              const len2 = dx * dx + dy * dy;
              const tt = len2 ? Math.max(0, Math.min(1, ((pos.x - prev.x) * dx + (pos.y - prev.y) * dy) / len2)) : 0;
              const x = prev.x + dx * tt;
              const y = prev.y + dy * tt;
              const d = Math.hypot(x - pos.x, y - pos.y);
              const t = (j + tt) / m;
              if (d < ed && t > 1e-6 && t < 1 - 1e-6) {
                ed = d;
                edge = { id: item.id, index: i, t, at: { u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t }, screen: { x, y } };
              }
            }
            prev = next;
          }
        }
      }
    }
  }
  return vertex ?? edge;
}
