/** Moving items and the box around them (map units), for dragging, nudging and pasting. */
import type { UV } from '../geo';
import { clampV, unwrapNear, wrapU } from '../geo';
import type { Item } from '../model';
import type { Bounds } from '../views/types';

/** Moves an item by (du, dv) map units, keeping its first point's u in [0, 1). */
export function moveItem(it: Item, du: number, dv: number): void {
  if (it.kind === 'label') {
    it.u = wrapU(it.u + du);
    it.v = clampV(it.v + dv);
    return;
  }
  it.points = it.points.map((o) => ({ u: o.u + du, v: clampV(o.v + dv) }));
  const shift = Math.floor(it.points[0].u);
  if (shift) for (const p of it.points) p.u -= shift;
}

/** Box around some items, unwrapped around the first point (null without items). */
export function itemsBounds(items: Item[]): Bounds | null {
  const pts = items.flatMap((i) => (i.kind === 'label' ? [{ u: i.u, v: i.v }] : i.points));
  if (!pts.length) return null;
  const ref = pts[0];
  const us = pts.map((p) => unwrapNear(ref, p).u);
  const vs = pts.map((p) => p.v);
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}

/** Middle of the box around some items (for pasting them where the pointer is). */
export function groupCentre(items: Item[]): UV {
  const b = itemsBounds(items)!;
  return { u: (b.u0 + b.u1) / 2, v: (b.v0 + b.v1) / 2 };
}
