/**
 * Pieces of the map's look shared by the map and its decorations: the reference width that
 * sizes are given for, line dashes, label symbols and contrast colours.
 */
import { iconPaths } from '../map-icons';
import type { Dash, Marker } from '../model';

/** Sizes (text, lines) are given for a map this wide; wider pictures scale them up. */
export const REFERENCE_WIDTH = 2048;

type Ctx = CanvasRenderingContext2D;

export function setDash(ctx: Ctx, dash: Dash, width: number): void {
  if (dash === 'dashed') ctx.setLineDash([width * 4, width * 2.5]);
  else if (dash === 'dotted') ctx.setLineDash([0.01, width * 2.2]);
  else ctx.setLineDash([]);
}

/** Draws a label symbol centred on (0,0); `size` is the label's font size in pixels. */
export function drawMarker(ctx: Ctx, marker: Marker, size: number, color: string, halo: string): void {
  if (marker === 'none') return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const icon = iconPaths(marker);
  if (icon) {
    // Tabler icons: 24×24 strokes, drawn about as tall as the text.
    const k = Math.max(4, size) / 24;
    ctx.scale(k, k);
    ctx.translate(-12, -12);
    if (halo && halo !== 'transparent') {
      ctx.strokeStyle = halo;
      ctx.lineWidth = 2 + Math.max(2.5, 4 / k);
      for (const p of icon) ctx.stroke(p);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, 1.6 / k);
    for (const p of icon) ctx.stroke(p);
    ctx.restore();
    return;
  }
  const r = Math.max(2, size * 0.28);
  ctx.fillStyle = color;
  ctx.strokeStyle = halo;
  ctx.lineWidth = Math.max(1, r * 0.45);
  ctx.beginPath();
  if (marker === 'dot') ctx.arc(0, 0, r, 0, Math.PI * 2);
  else if (marker === 'square') ctx.rect(-r, -r, 2 * r, 2 * r);
  else if (marker === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r * 1.6 : r * 0.7;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
  }
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

/** Light or dark contrast colour for a hex colour. */
export function contrastOf(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#000000' : '#ffffff';
}
