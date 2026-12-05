/**
 * Drawing on the editing layer over the map (screen pixels): the selection, its handles, the
 * line being drawn, the magnet's ring, the selection rectangle and the export area.
 */
import type { XY } from '../geo';
import type { Bounds, MapView } from '../views/types';
import type { Snap } from './snap';

type Ctx = CanvasRenderingContext2D;

/** Colour of what is selected or being chosen. */
export const SELECT_COLOR = '#00e0ff';

/** A line through screen points; a null (behind the globe) lifts the pen. */
export function strokeScreen(ctx: Ctx, scr: Array<XY | null>): void {
  ctx.beginPath();
  let pen = false;
  for (const p of scr) {
    if (!p) {
      pen = false;
      continue;
    }
    if (pen) ctx.lineTo(p.x, p.y);
    else ctx.moveTo(p.x, p.y);
    pen = true;
  }
  ctx.stroke();
}

/** The export area: everything else darkened, and a dashed frame. */
export function drawExportArea(ctx: Ctx, view: MapView, a: Bounds): void {
  const rects: Array<[number, number, number, number]> = [];
  for (const c of view.copies()) {
    const p = view.uvToScreen({ u: a.u0, v: a.v0 }, a.u0, c);
    const q = view.uvToScreen({ u: a.u1, v: a.v1 }, a.u0, c);
    if (p && q) rects.push([p.x, p.y, q.x - p.x, q.y - p.y]);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (const r of rects) ctx.rect(...r);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fill('evenodd');
  ctx.strokeStyle = SELECT_COLOR;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  for (const r of rects) ctx.strokeRect(...r);
  ctx.restore();
}

/** The ring on the point the pointer would stick to (smaller on an edge than on a vertex). */
export function drawSnapRing(ctx: Ctx, snap: Snap): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(snap.screen.x, snap.screen.y, snap.t ? 6 : 8, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ff3df2';
  ctx.stroke();
  ctx.restore();
}

/** The selection rectangle being dragged (screen corners). */
export function drawSelectionRect(ctx: Ctx, b: { x0: number; y0: number; x1: number; y1: number }): void {
  ctx.save();
  ctx.strokeStyle = SELECT_COLOR;
  ctx.fillStyle = 'rgba(0,224,255,0.12)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  const x = Math.min(b.x0, b.x1);
  const y = Math.min(b.y0, b.y1);
  ctx.fillRect(x, y, Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
  ctx.strokeRect(x, y, Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
  ctx.restore();
}

/**
 * Handles of a route or region: vertices white, mid-points (drag one to add a point) light.
 * `R` is the handle's radius; `dense` (many vertices, e.g. from the magic wand) draws them
 * small to keep the shape readable.
 */
export function drawHandles(ctx: Ctx, handles: Array<{ kind: string; at: XY }>, R: number, dense: boolean): void {
  ctx.save();
  ctx.setLineDash([]);
  for (const h of handles) {
    const mid = h.kind === 'mid';
    ctx.beginPath();
    if (dense) {
      ctx.arc(h.at.x, h.at.y, mid ? 2.5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = mid ? 'rgba(0,224,255,0.6)' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = mid ? SELECT_COLOR : '#0077aa';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (mid) {
      ctx.arc(h.at.x, h.at.y, R - 2.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,224,255,0.35)';
      ctx.fill();
      ctx.strokeStyle = SELECT_COLOR;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.arc(h.at.x, h.at.y, R - 1, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#0077aa';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * A line being drawn or measured: dashed in `color` over a dark edge, with a dot on each point
 * placed (`dots`). `path` may run on to the pointer.
 */
export function drawDraft(ctx: Ctx, path: Array<XY | null>, dots: Array<XY | null>, color: string): void {
  ctx.save();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  strokeScreen(ctx, path);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  ctx.setLineDash([6, 4]);
  strokeScreen(ctx, path);
  ctx.setLineDash([]);
  for (const s of dots) {
    if (!s) continue;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

/** A short text next to the pointer (the live length or area), legible on any map. */
export function drawPointerText(ctx: Ctx, text: string, x: number, y: number, color: string): void {
  ctx.save();
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#000';
  ctx.fillStyle = color;
  ctx.strokeText(text, x + 14, y - 10);
  ctx.fillText(text, x + 14, y - 10);
  ctx.restore();
}
