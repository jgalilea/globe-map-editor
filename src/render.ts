/**
 * Draws the map plus every visible layer into an equirectangular canvas. The same picture is
 * shown on the flat view, used as the globe texture and downloaded as PNG.
 */
import { t } from './i18n';
import { ALL_MARKERS, iconPaths } from './map-icons';
import type { UV } from './geo';
import { pathLength, pointAlong, polygonArea, polygonCentroid, samplePath } from './geo';
import type { Dash, Item, LabelItem, Marker, Project, RegionItem, RouteItem } from './model';
import { LABEL_PRESETS } from './model';
import { formatArea, formatDistance, formatDuration, resolveUnit, scaleBar, travelDays } from './units';

export const REFERENCE_WIDTH = 2048;

type Ctx = CanvasRenderingContext2D;

export interface RenderOptions {
  width: number;
  height: number;
  image: CanvasImageSource | null;
  project: Project;
  includeScale?: boolean;
  /** Item ids not to draw (e.g. while hidden for editing). */
  skip?: Set<string>;
  /** Without an image, leave the map transparent instead of the plain sea colour. */
  noBackground?: boolean;
  /** Called before each part is drawn (base image, grid, each layer, scale): for SVG groups. */
  onGroup?: (id: string, name: string) => void;
  /**
   * Only this part of the map, filling `width` × `height` (map units; u1 may pass 1 to cross the
   * antimeridian). The whole map by default.
   */
  area?: MapArea;
}

/** A rectangle of the map in map units, u0 ≤ u1 ≤ u0 + 1 and 0 ≤ v0 < v1 ≤ 1. */
export interface MapArea {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** Height in pixels of an export of `area` that is `width` pixels wide. */
export function areaHeight(width: number, area: MapArea): number {
  return Math.max(1, Math.round((width * (area.v1 - area.v0)) / (2 * (area.u1 - area.u0))));
}

/** Pixel size of an image (or canvas) source. */
function sourceSize(img: CanvasImageSource): { w: number; h: number } {
  const any = img as { naturalWidth?: number; naturalHeight?: number; width?: number | SVGAnimatedLength; height?: number | SVGAnimatedLength };
  const w = any.naturalWidth || (typeof any.width === 'number' ? any.width : 0);
  const h = any.naturalHeight || (typeof any.height === 'number' ? any.height : 0);
  return { w, h };
}

export function renderComposite(ctx: Ctx, opts: RenderOptions): void {
  const area = opts.area ?? { u0: 0, u1: 1, v0: 0, v1: 1 };
  // The whole map's size at this scale; the canvas shows `area` of it.
  const W = opts.width / (area.u1 - area.u0);
  const H = W / 2;
  // Map copies (whole turns) that show in the area.
  const turns: number[] = [];
  for (let k = Math.floor(area.u0); k < area.u1; k++) turns.push(k);
  const at = (k: number) => ctx.setTransform(1, 0, 0, 1, (k - area.u0) * W, -area.v0 * H);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, opts.width, opts.height);
  if (opts.image || !opts.noBackground) opts.onGroup?.('map-image', t('Mapa'));
  for (const k of turns) {
    // Only the part of the image in view (a small area of a big map stays small).
    const a = Math.max(area.u0, k) - k;
    const b = Math.min(area.u1, k + 1) - k;
    if (b - a < 1e-9) continue;
    at(k);
    if (opts.image) {
      const { w, h } = sourceSize(opts.image);
      if (w && h) ctx.drawImage(opts.image, a * w, area.v0 * h, (b - a) * w, (area.v1 - area.v0) * h, a * W, area.v0 * H, (b - a) * W, (area.v1 - area.v0) * H);
    } else if (!opts.noBackground) {
      ctx.fillStyle = '#1b3a5c';
      ctx.fillRect(a * W, area.v0 * H, (b - a) * W, (area.v1 - area.v0) * H);
    }
  }
  const s = W / REFERENCE_WIDTH;
  if (opts.project.settings.grid) {
    opts.onGroup?.('grid', t('Cuadrícula'));
    for (const k of turns) {
      at(k);
      drawGraticule(ctx, W, H, opts.project.settings, s);
    }
  }
  for (const layer of opts.project.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    opts.onGroup?.(layer.id, layer.name);
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    for (const item of layer.items) {
      if (opts.skip?.has(item.id)) continue;
      for (const off of wrapOffsets(item, area.u0, area.u1)) {
        ctx.save();
        at(off);
        drawItem(ctx, item, W, H, s, opts.project);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // The title and the legend belong to the picture, like the scale bar.
  if (opts.includeScale) drawDecorations(ctx, opts.project, { x: 0, y: 0, w: opts.width, h: opts.height }, opts.onGroup);
  if (opts.includeScale && opts.project.settings.showScale) opts.onGroup?.('scale', t('Escala'));
  if (opts.includeScale && opts.project.settings.showScale) drawScaleBar(ctx, opts.width, opts.height, opts.project, W, s);
  ctx.restore();
}

/** Longitudes and latitudes of the grid lines, in degrees. */
export function graticuleLines(step: number): { lons: number[]; lats: number[] } {
  const lons: number[] = [];
  const lats: number[] = [];
  for (let lon = -180; lon <= 180 + 1e-9; lon += step) lons.push(lon);
  for (let lat = -90 + step; lat < 90 - 1e-9; lat += step) lats.push(lat);
  // Steps that don't divide 90 (e.g. 20°) still get the equator.
  if (!lats.some((l) => Math.abs(l) < 1e-9)) lats.push(0);
  return { lons, lats: lats.sort((a, b) => a - b) };
}

/** Text of a grid line's degrees: 30°N, 45°W, 0°… */
export function degreeLabel(value: number, axis: 'lat' | 'lon'): string {
  const v = Math.round(value * 100) / 100;
  if (v === 0 || (axis === 'lon' && Math.abs(v) === 180)) return `${Math.abs(v)}°`;
  const dir = axis === 'lat' ? (v > 0 ? t('N') : t('S')) : v > 0 ? t('E') : t('O');
  return `${Math.abs(v)}°${dir}`;
}

/** Meridians and parallels (the equator and prime meridian a little thicker), with their degrees. */
function drawGraticule(ctx: Ctx, W: number, H: number, st: Project['settings'], s: number): void {
  const { lons, lats } = graticuleLines(st.gridStep);
  const x = (lon: number) => ((lon + 180) / 360) * W;
  const y = (lat: number) => ((90 - lat) / 180) * H;
  const width = Math.max(1, 1.3 * s);
  ctx.save();
  ctx.globalAlpha = st.gridOpacity;
  ctx.strokeStyle = st.gridColor;
  for (const lon of lons) {
    ctx.lineWidth = lon === 0 ? width * 2 : width;
    ctx.beginPath();
    ctx.moveTo(x(lon), 0);
    ctx.lineTo(x(lon), H);
    ctx.stroke();
  }
  for (const lat of lats) {
    ctx.lineWidth = lat === 0 ? width * 2 : width;
    ctx.beginPath();
    ctx.moveTo(0, y(lat));
    ctx.lineTo(W, y(lat));
    ctx.stroke();
  }
  if (st.gridLabels) {
    const size = 13 * s;
    ctx.font = `${size}px system-ui, sans-serif`;
    const halo = contrastOf(st.gridColor);
    ctx.globalAlpha = Math.min(1, st.gridOpacity + 0.35);
    // Meridians along the equator, parallels along the prime meridian (not at the crossing twice).
    for (const lon of lons) {
      if (lon === -180) continue;
      ctx.save();
      ctx.translate(x(lon) + size * 0.4, y(0) - size * 0.75);
      haloLeft(ctx, degreeLabel(lon, 'lon'), size, st.gridColor, halo);
      ctx.restore();
    }
    for (const lat of lats) {
      if (lat === 0) continue;
      ctx.save();
      ctx.translate(x(0) + size * 0.4, y(lat) - size * 0.75);
      haloLeft(ctx, degreeLabel(lat, 'lat'), size, st.gridColor, halo);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Text starting at (0,0), with a halo. */
function haloLeft(ctx: Ctx, text: string, size: number, color: string, halo: string): void {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = Math.max(2, size * 0.22);
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
}

/**
 * Horizontal copies (in map widths) needed so an item crossing the antimeridian shows on both
 * sides of the part of the map from `lo` to `hi`.
 */
export function wrapOffsets(item: Item, lo = 0, hi = 1): number[] {
  let min: number;
  let max: number;
  if (item.kind === 'label') {
    min = item.u - 0.15;
    max = item.u + 0.15;
  } else {
    min = Math.min(...item.points.map((p) => p.u)) - 0.05;
    max = Math.max(...item.points.map((p) => p.u)) + 0.05;
  }
  const out: number[] = [];
  for (let k = Math.floor(lo) - 2; k <= Math.ceil(hi) + 1; k++) if (max + k > lo && min + k < hi) out.push(k);
  return out;
}

function drawItem(ctx: Ctx, item: Item, W: number, H: number, s: number, project: Project): void {
  if (item.kind === 'label') drawLabel(ctx, item, W, H, s);
  else if (item.kind === 'route') drawRoute(ctx, item, W, H, s, project);
  else drawRegion(ctx, item, W, H, s, project);
}

function setDash(ctx: Ctx, dash: Dash, width: number): void {
  if (dash === 'dashed') ctx.setLineDash([width * 4, width * 2.5]);
  else if (dash === 'dotted') ctx.setLineDash([0.01, width * 2.2]);
  else ctx.setLineDash([]);
}

function tracePath(ctx: Ctx, pts: UV[], W: number, H: number): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.u * W, p.v * H) : ctx.lineTo(p.u * W, p.v * H)));
}

export function labelFont(l: LabelItem, s: number): string {
  return `${l.italic ? 'italic ' : ''}${l.bold ? 'bold ' : ''}${Math.max(1, l.size * s)}px ${l.font}`;
}

export function labelDisplayText(l: LabelItem): string {
  return l.uppercase ? l.text.toUpperCase() : l.text;
}

/**
 * Pieces text is drawn in: letter by letter with spacing; otherwise whole, which keeps its
 * kerning (and stays one text in the SVG export).
 */
function textPieces(text: string, spacing: number): string[] {
  return spacing ? [...text] : [text];
}

/** Width of text drawn with letter spacing. */
function spacedWidth(ctx: Ctx, text: string, spacing: number): number {
  const pieces = textPieces(text, spacing);
  return pieces.reduce((a, c) => a + ctx.measureText(c).width, 0) + spacing * Math.max(0, pieces.length - 1);
}

/** Width of text drawn one letter at a time. */
function lettersWidth(ctx: Ctx, text: string, spacing: number): number {
  const chars = [...text];
  return chars.reduce((a, c) => a + ctx.measureText(c).width, 0) + spacing * Math.max(0, chars.length - 1);
}

/** Draws text with letter spacing and a halo, centred on (0,0). Returns its width. */
function haloText(ctx: Ctx, text: string, size: number, spacing: number, color: string, halo: string): number {
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const chars = textPieces(text, spacing);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  const draw = (fn: (c: string, x: number) => void) => {
    let x = -total / 2;
    chars.forEach((c, i) => {
      fn(c, x);
      x += widths[i] + spacing;
    });
  };
  ctx.textAlign = 'left';
  if (halo && halo !== 'transparent') {
    ctx.strokeStyle = halo;
    ctx.lineWidth = Math.max(2, size * 0.22);
    draw((c, x) => ctx.strokeText(c, x, 0));
  }
  ctx.fillStyle = color;
  draw((c, x) => ctx.fillText(c, x, 0));
  return total;
}

/**
 * Layout of text bent along a circular arc, centred on (0,0): where each letter's middle goes
 * and how it turns. `curve` -100…100 is the bend (100 = half a circle, arching up).
 */
export function arcLayout(widths: number[], spacing: number, curve: number): { x: number; y: number; angle: number }[] {
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, widths.length - 1);
  const theta = (Math.abs(curve) / 100) * Math.PI;
  const R = theta > 1e-4 ? total / theta : Infinity;
  const sign = curve >= 0 ? 1 : -1;
  let x = -total / 2;
  return widths.map((w) => {
    const mid = x + w / 2;
    x += w + spacing;
    if (!Number.isFinite(R)) return { x: mid, y: 0, angle: 0 };
    const phi = mid / R;
    return { x: R * Math.sin(phi), y: sign * R * (1 - Math.cos(phi)), angle: sign * phi };
  });
}

/** Box of arc text around (0,0): half its width, and how far it reaches up and down. */
export function arcBox(total: number, size: number, curve: number): { half: number; top: number; bottom: number } {
  const theta = (Math.abs(curve) / 100) * Math.PI;
  if (theta < 1e-4) return { half: total / 2, top: -size * 0.6, bottom: size * 0.6 };
  const R = total / theta;
  const sag = R * (1 - Math.cos(theta / 2));
  const half = R * Math.sin(Math.min(theta / 2, Math.PI / 2)) + size * 0.3;
  return curve > 0 ? { half, top: -size * 0.6, bottom: sag + size * 0.6 } : { half, top: -sag - size * 0.6, bottom: size * 0.6 };
}

/** Letters placed one by one (`at` gives each letter's middle and turn), halo first, then fill. */
function placedText(ctx: Ctx, chars: string[], at: Array<{ x: number; y: number; angle: number }>, size: number, color: string, halo: string): void {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  const pass = (fn: (c: string) => void) =>
    chars.forEach((c, i) => {
      ctx.save();
      ctx.translate(at[i].x, at[i].y);
      ctx.rotate(at[i].angle);
      fn(c);
      ctx.restore();
    });
  if (halo && halo !== 'transparent') {
    ctx.strokeStyle = halo;
    ctx.lineWidth = Math.max(2, size * 0.22);
    pass((c) => ctx.strokeText(c, 0, 0));
  }
  ctx.fillStyle = color;
  pass((c) => ctx.fillText(c, 0, 0));
}

/**
 * Text that follows a line (map pixels), centred on its middle and `offset` pixels to its left
 * (above, going rightwards). It reads left to right: a line drawn the other way is turned round.
 */
export function pathTextLayout(pts: Array<{ x: number; y: number }>, widths: number[], offset: number): Array<{ x: number; y: number; angle: number }> | null {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = cum[cum.length - 1];
  if (!(L > 0)) return null;
  const at = (d: number) => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < d) i++;
    // Segments with no length don't give a direction: look for the next real one.
    let a = i - 1;
    while (a > 0 && cum[i] - cum[a] === 0) a--;
    const seg = cum[i] - cum[a] || 1;
    const t = (d - cum[a]) / seg;
    const x = pts[a].x + (pts[i].x - pts[a].x) * t;
    const y = pts[a].y + (pts[i].y - pts[a].y) * t;
    return { x, y, angle: Math.atan2(pts[i].y - pts[a].y, pts[i].x - pts[a].x) };
  };
  // Upright: if the line runs leftwards in the middle, lay the text along it backwards.
  const mid = at(L / 2);
  if (Math.cos(mid.angle) < 0) return pathTextLayout([...pts].reverse(), widths, offset);
  const total = widths.reduce((a, b) => a + b, 0);
  let d = L / 2 - total / 2;
  return widths.map((w) => {
    const p = at(d + w / 2);
    d += w;
    return { x: p.x + Math.sin(p.angle) * offset, y: p.y - Math.cos(p.angle) * offset, angle: p.angle };
  });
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

/** Size in map pixels of a label's text box (used for hit testing). */
export function measureLabel(
  ctx: Ctx,
  l: LabelItem,
  s: number,
): { left: number; right: number; h: number; cy: number; textOffsetX: number } {
  ctx.save();
  ctx.font = labelFont(l, s);
  const text = labelDisplayText(l);
  // Bent, it is drawn letter by letter (as with spacing): measure it the same way.
  const w = l.curve ? lettersWidth(ctx, text, l.spacing * s) : spacedWidth(ctx, text, l.spacing * s);
  ctx.restore();
  const size = l.size * s;
  // A bent name is wider than it is long only up to half a circle: its box comes from the arc.
  const box = arcBox(w, size, l.curve);
  const h = Math.max(size * 1.2, box.bottom - box.top);
  const cy = l.curve ? (box.top + box.bottom) / 2 : 0;
  const half = box.half;
  if (l.marker === 'none') return { left: -half, right: half, h, cy, textOffsetX: 0 };
  const textOffsetX = size * 0.5 + half + 4 * s;
  return { left: -size * 0.5, right: textOffsetX + half, h: Math.max(h, size * 1.2), cy, textOffsetX };
}

function drawLabel(ctx: Ctx, l: LabelItem, W: number, H: number, s: number): void {
  ctx.save();
  ctx.translate(l.u * W, l.v * H);
  ctx.rotate((l.rotation * Math.PI) / 180);
  const size = l.size * s;
  ctx.font = labelFont(l, s);
  const text = labelDisplayText(l);
  if (l.marker !== 'none') {
    drawMarker(ctx, l.marker, size, l.color, l.halo);
    const { textOffsetX } = measureLabel(ctx, l, s);
    ctx.translate(textOffsetX, 0);
  }
  if (l.curve) {
    const chars = [...text];
    const widths = chars.map((c) => ctx.measureText(c).width);
    placedText(ctx, chars, arcLayout(widths, l.spacing * s, l.curve), size, l.color, l.halo);
  } else haloText(ctx, text, size, l.spacing * s, l.color, l.halo);
  ctx.restore();
}

function drawArrowHead(ctx: Ctx, x: number, y: number, angle: number, size: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.6, size * 0.7);
  ctx.lineTo(-size * 0.6, -size * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function routeInfoText(r: RouteItem, project: Project): string {
  const unit = resolveUnit(project.settings);
  const km = pathLength(r.points, r.smooth, project.settings.radiusKm);
  const parts: string[] = [];
  if (r.showName && r.name) parts.push(r.name);
  if (r.showDistance) parts.push(formatDistance(km, unit));
  if (r.showDuration) parts.push(formatDuration(travelDays(km, r.kmPerDay)));
  return parts.join(' · ');
}

export function regionInfoText(r: RegionItem, project: Project): string[] {
  const unit = resolveUnit(project.settings);
  const lines: string[] = [];
  if (r.showName && r.name) lines.push(r.name);
  if (r.showArea) lines.push(formatArea(polygonArea(r.points, project.settings.radiusKm, r.smooth), unit));
  return lines;
}

function drawRoute(ctx: Ctx, r: RouteItem, W: number, H: number, s: number, project: Project): void {
  const pts = samplePath(r.points, r.smooth, false);
  if (pts.length < 2) return;
  const width = Math.max(0.5, r.width * s);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Soft outline so the route reads on any background.
  tracePath(ctx, pts, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = width + 2.5 * s;
  setDash(ctx, r.dash, width);
  ctx.stroke();
  tracePath(ctx, pts, W, H);
  ctx.strokeStyle = r.color;
  ctx.lineWidth = width;
  ctx.stroke();
  // End points.
  ctx.setLineDash([]);
  ctx.fillStyle = r.color;
  const a = pts[0];
  ctx.beginPath();
  ctx.arc(a.u * W, a.v * H, width * 1.4, 0, Math.PI * 2);
  ctx.fill();
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  if (r.arrow) {
    const ang = Math.atan2((last.v - prev.v) * H, (last.u - prev.u) * W);
    drawArrowHead(ctx, last.u * W, last.v * H, ang, width * 3 + 4 * s, r.color);
  } else {
    ctx.beginPath();
    ctx.arc(last.u * W, last.v * H, width * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const info = routeInfoText(r, project);
  const size = 13 * s;
  if (info && r.nameAlong) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    const chars = [...info];
    const placed = pathTextLayout(
      pts.map((p) => ({ x: p.u * W, y: p.v * H })),
      chars.map((c) => ctx.measureText(c).width),
      width + 10 * s,
    );
    if (placed) placedText(ctx, chars, placed, size, r.color, '#ffffff');
  } else if (info) {
    const { p, angle } = pointAlong(pts, 0.5);
    let ang = Math.atan2(Math.sin(angle) * H, Math.cos(angle) * W);
    if (ang > Math.PI / 2) ang -= Math.PI;
    if (ang < -Math.PI / 2) ang += Math.PI;
    ctx.translate(p.u * W, p.v * H);
    ctx.rotate(ang);
    ctx.translate(0, -(width + 10 * s));
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    haloText(ctx, info, size, 0, r.color, '#ffffff');
  }
  ctx.restore();
}

function drawRegion(ctx: Ctx, r: RegionItem, W: number, H: number, s: number, project: Project): void {
  const pts = samplePath(r.points, r.smooth, true);
  if (pts.length < 4) return;
  ctx.save();
  tracePath(ctx, pts, W, H);
  ctx.closePath();
  if (r.fillOpacity > 0) {
    ctx.globalAlpha *= r.fillOpacity;
    ctx.fillStyle = r.fill;
    ctx.fill();
    ctx.globalAlpha /= r.fillOpacity;
  }
  if (r.strokeWidth > 0) {
    const w = r.strokeWidth * s;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    setDash(ctx, r.dash, w);
    ctx.strokeStyle = r.stroke;
    ctx.lineWidth = w;
    ctx.stroke();
  }
  const lines = regionInfoText(r, project);
  if (lines.length) {
    const c = regionLabelAt(r);
    ctx.translate(c.u * W, c.v * H);
    lines.forEach((line, i) => {
      const { size, font, spacing } = regionLineStyle(r, i, s);
      ctx.font = font;
      haloText(ctx, line, size, spacing, r.labelColor, 'rgba(0,0,0,0.65)');
      ctx.translate(0, size * 1.15);
    });
  }
  ctx.restore();
}

/** Where a region's name is drawn: its centre, moved by `labelOffset` if the user dragged it. */
export function regionLabelAt(r: RegionItem): UV {
  const c = polygonCentroid(r.points);
  return r.labelOffset ? { u: c.u + r.labelOffset.u, v: c.v + r.labelOffset.v } : c;
}

/** Size, font and letter spacing of line `i` of a region's text (the name is bigger). */
function regionLineStyle(r: RegionItem, i: number, s: number): { size: number; font: string; spacing: number } {
  const name = i === 0 && r.showName;
  const size = (name ? r.labelSize : r.labelSize * 0.6) * s;
  return { size, font: `${name ? 'bold ' : ''}${size}px ${r.font}`, spacing: name ? size * 0.12 : 0 };
}

/**
 * Box of a region's text in map pixels, around `regionLabelAt` (for picking and dragging it),
 * or null when it shows no text.
 */
export function measureRegionLabel(ctx: Ctx, r: RegionItem, project: Project, s: number): { w: number; top: number; bottom: number } | null {
  const lines = regionInfoText(r, project);
  if (!lines.length) return null;
  ctx.save();
  let w = 0;
  let y = 0;
  let top = 0;
  let bottom = 0;
  lines.forEach((line, i) => {
    const { size, font, spacing } = regionLineStyle(r, i, s);
    ctx.font = font;
    const lw = spacedWidth(ctx, line, spacing);
    w = Math.max(w, lw);
    if (i === 0) top = -size * 0.6;
    bottom = y + size * 0.6;
    y += size * 1.15;
  });
  ctx.restore();
  return { w, top, bottom };
}

// ------------------------------------------------------------ title and legend

/** The picture the title and legend are placed in (an export, or the map as seen on screen). */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LegendSample =
  | { kind: 'marker'; marker: Marker; color: string; halo: string }
  | { kind: 'route'; color: string; dash: Dash; width: number }
  | { kind: 'region'; fill: string; fillOpacity: number; stroke: string; strokeWidth: number; dash: Dash };

export interface LegendEntry {
  key: string;
  /** Its text before the user's changes. */
  auto: string;
  label: string;
  hidden: boolean;
  sample: LegendSample;
}

/**
 * The legend: one entry per symbol (and colour), route style and region colour on the visible
 * layers, top layer first. Named after the one item that uses it, or its layer when several do;
 * symbols after their name type (Capital, City) or the symbol's name.
 */
export function legendEntries(project: Project): LegendEntry[] {
  const found = new Map<string, LegendEntry & { count: number }>();
  for (const layer of [...project.layers].reverse()) {
    if (!layer.visible) continue;
    for (const item of layer.items) {
      let key: string;
      let auto: string;
      let sample: LegendSample;
      if (item.kind === 'label') {
        if (item.marker === 'none') continue;
        key = `marker:${item.marker}:${item.color}`;
        const preset = LABEL_PRESETS[item.preset];
        auto = preset.props.marker === item.marker ? preset.name : (ALL_MARKERS.find((m) => m.id === item.marker)?.name ?? item.marker);
        sample = { kind: 'marker', marker: item.marker, color: item.color, halo: item.halo };
      } else if (item.kind === 'route') {
        key = `route:${item.color}:${item.dash}`;
        auto = item.name || layer.name;
        sample = { kind: 'route', color: item.color, dash: item.dash, width: item.width };
      } else {
        key = `region:${item.fill}:${item.stroke}`;
        auto = item.name || layer.name;
        sample = { kind: 'region', fill: item.fill, fillOpacity: item.fillOpacity, stroke: item.stroke, strokeWidth: item.strokeWidth, dash: item.dash };
      }
      const prev = found.get(key);
      if (prev) {
        prev.count++;
        if (item.kind !== 'label') prev.auto = layer.name;
        continue;
      }
      found.set(key, { key, auto, label: auto, hidden: false, sample, count: 1 });
    }
  }
  const overrides = project.settings.legend.entries;
  return [...found.values()].map(({ count: _count, ...e }) => {
    const o = overrides[e.key];
    return { ...e, label: o?.text?.trim() ? o.text : e.auto, hidden: !!o?.hidden };
  });
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A box of w × h with its middle at (fx, fy) of the frame, kept inside it. */
function placeIn(frame: Frame, fx: number, fy: number, w: number, h: number): Box {
  const x = frame.x + fx * frame.w - w / 2;
  const y = frame.y + fy * frame.h - h / 2;
  return {
    x: w >= frame.w ? frame.x : Math.min(frame.x + frame.w - w, Math.max(frame.x, x)),
    y: h >= frame.h ? frame.y : Math.min(frame.y + frame.h - h, Math.max(frame.y, y)),
    w,
    h,
  };
}

/** Size of the title and legend for a picture this wide (they grow with it). */
function decoScale(frame: Frame, size: number): number {
  return (frame.w / REFERENCE_WIDTH) * size;
}

interface TitleLayout {
  box: Box;
  text: string;
  sub: string;
  fs: number;
  subFs: number;
  k: number;
}

function titleLayout(ctx: Ctx, project: Project, frame: Frame): TitleLayout | null {
  const st = project.settings.title;
  if (!st.show) return null;
  const text = st.text.trim() || project.name;
  if (!text) return null;
  const k = decoScale(frame, st.size);
  const fs = 34 * k;
  const subFs = 16 * k;
  const pad = 14 * k;
  ctx.save();
  ctx.font = `bold ${fs}px ${st.font}`;
  let w = ctx.measureText(text).width;
  if (st.subtitle) {
    ctx.font = `italic ${subFs}px ${st.font}`;
    w = Math.max(w, ctx.measureText(st.subtitle).width);
  }
  ctx.restore();
  const h = fs * 1.25 + (st.subtitle ? subFs * 1.5 : 0) + pad * 2;
  return { box: placeIn(frame, st.x, st.y, w + pad * 3, h), text, sub: st.subtitle, fs, subFs, k };
}

interface LegendLayout {
  box: Box;
  entries: LegendEntry[];
  k: number;
}

function legendLayout(ctx: Ctx, project: Project, frame: Frame): LegendLayout | null {
  const st = project.settings.legend;
  if (!st.show) return null;
  const entries = legendEntries(project).filter((e) => !e.hidden);
  if (!entries.length) return null;
  const k = decoScale(frame, st.size);
  const font = project.settings.title.font;
  ctx.save();
  ctx.font = `bold ${16 * k}px ${font}`;
  let w = st.title ? ctx.measureText(st.title).width : 0;
  ctx.font = `${14 * k}px ${font}`;
  for (const e of entries) w = Math.max(w, 30 * k + 10 * k + ctx.measureText(e.label).width);
  ctx.restore();
  const h = 12 * k * 2 + (st.title ? 16 * k * 1.6 : 0) + entries.length * 14 * k * 1.75;
  return { box: placeIn(frame, st.x, st.y, w + 12 * k * 2, h), entries, k };
}

/** Where the title and the legend are, for picking and dragging them. */
export function decorationBoxes(ctx: Ctx, project: Project, frame: Frame): Array<{ id: 'title' | 'legend'; box: Box }> {
  const out: Array<{ id: 'title' | 'legend'; box: Box }> = [];
  const title = titleLayout(ctx, project, frame);
  if (title) out.push({ id: 'title', box: title.box });
  const legend = legendLayout(ctx, project, frame);
  if (legend) out.push({ id: 'legend', box: legend.box });
  return out;
}

/** The box behind the title or legend: its colour and frame (simple or double line). */
function decoBox(ctx: Ctx, b: Box, project: Project, k: number): void {
  const st = project.settings.title;
  ctx.save();
  ctx.setLineDash([]);
  if (st.backgroundOpacity > 0) {
    ctx.globalAlpha *= st.backgroundOpacity;
    ctx.fillStyle = st.background;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.globalAlpha /= st.backgroundOpacity;
  }
  ctx.strokeStyle = st.color;
  if (st.frame !== 'none') {
    ctx.lineWidth = Math.max(1, (st.frame === 'double' ? 2.2 : 1.4) * k);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
  }
  if (st.frame === 'double') {
    const inset = 4 * k;
    ctx.lineWidth = Math.max(0.6, 0.9 * k);
    ctx.strokeRect(b.x + inset, b.y + inset, b.w - inset * 2, b.h - inset * 2);
  }
  ctx.restore();
}

/** Title and legend boxes, where the user put them in this picture. */
export function drawDecorations(ctx: Ctx, project: Project, frame: Frame, onGroup?: (id: string, name: string) => void): void {
  const st = project.settings.title;
  // Without a box behind, the text gets a halo of the box colour to stay legible.
  const halo = st.backgroundOpacity < 0.5 ? st.background : 'transparent';
  const title = titleLayout(ctx, project, frame);
  if (title) {
    onGroup?.('title', t('Título'));
    const { box: b, k } = title;
    ctx.save();
    decoBox(ctx, b, project, k);
    const cx = b.x + b.w / 2;
    let y = b.y + 14 * k + title.fs * 0.62;
    ctx.translate(cx, y);
    ctx.font = `bold ${title.fs}px ${st.font}`;
    haloText(ctx, title.text, title.fs, 0, st.color, halo);
    if (title.sub) {
      y = title.fs * 0.62 + title.subFs * 1.05;
      ctx.translate(0, y);
      ctx.font = `italic ${title.subFs}px ${st.font}`;
      haloText(ctx, title.sub, title.subFs, 0, st.color, halo);
    }
    ctx.restore();
  }
  const legend = legendLayout(ctx, project, frame);
  if (legend) {
    onGroup?.('legend', t('Leyenda'));
    const { box: b, k, entries } = legend;
    const lt = project.settings.legend.title;
    ctx.save();
    decoBox(ctx, b, project, k);
    const pad = 12 * k;
    let y = b.y + pad;
    if (lt) {
      ctx.save();
      ctx.translate(b.x + b.w / 2, y + 16 * k * 0.7);
      ctx.font = `bold ${16 * k}px ${st.font}`;
      haloText(ctx, lt, 16 * k, 0, st.color, halo);
      ctx.restore();
      y += 16 * k * 1.6;
    }
    const fs = 14 * k;
    const row = fs * 1.75;
    for (const e of entries) {
      const cy = y + row / 2;
      ctx.save();
      ctx.translate(b.x + pad + 15 * k, cy);
      drawSample(ctx, e.sample, k);
      ctx.restore();
      ctx.save();
      ctx.font = `${fs}px ${st.font}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      if (halo !== 'transparent') {
        ctx.strokeStyle = halo;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2, fs * 0.22);
        ctx.strokeText(e.label, b.x + pad + 40 * k, cy);
      }
      ctx.fillStyle = st.color;
      ctx.fillText(e.label, b.x + pad + 40 * k, cy);
      ctx.restore();
      y += row;
    }
    ctx.restore();
  }
}

/** A legend entry's little picture, centred on (0,0), 30k wide. */
function drawSample(ctx: Ctx, s: LegendSample, k: number): void {
  if (s.kind === 'marker') {
    drawMarker(ctx, s.marker, 17 * k, s.color, s.halo);
    return;
  }
  if (s.kind === 'route') {
    const w = Math.max(1, Math.min(6, s.width) * k);
    ctx.lineCap = 'round';
    setDash(ctx, s.dash, w);
    ctx.strokeStyle = s.color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(-14 * k, 0);
    ctx.lineTo(14 * k, 0);
    ctx.stroke();
    return;
  }
  const bw = 26 * k;
  const bh = 15 * k;
  if (s.fillOpacity > 0) {
    ctx.globalAlpha *= Math.max(0.25, s.fillOpacity);
    ctx.fillStyle = s.fill;
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    ctx.globalAlpha /= Math.max(0.25, s.fillOpacity);
  }
  if (s.strokeWidth > 0) {
    const w = Math.max(1, Math.min(4, s.strokeWidth) * k);
    setDash(ctx, s.dash, w);
    ctx.strokeStyle = s.stroke;
    ctx.lineWidth = w;
    ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
  }
}

/** Light or dark contrast colour for a hex colour. */
function contrastOf(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#000000' : '#ffffff';
}

/**
 * Scale bar, styled by the project settings. `mapWidthPx` is how many pixels of `ctx` the full
 * map width occupies (differs from the canvas width on a zoomed view).
 */
export function drawScaleBar(ctx: Ctx, canvasW: number, canvasH: number, project: Project, mapWidthPx: number, s = 1): void {
  const st = project.settings;
  const unit = resolveUnit(st);
  const k = Math.max(s, 0.6) * st.scaleSize;
  const bar = scaleBar(mapWidthPx, st.radiusKm, unit, Math.min(canvasW * 0.35, 220 * k));
  if (!(bar.px > 0)) return;
  const fs = Math.max(9, 13 * k);
  const h = Math.max(4, 7 * k);
  const pad = 10 * k;
  const margin = 14 * Math.max(s, 0.8);
  const boxW = bar.px + pad * 2 + fs * 3;
  const boxH = h + fs * (st.scaleNote ? 3 : 1.9) + pad;
  const left = st.scalePosition.endsWith('left');
  const top = st.scalePosition.startsWith('top');
  const bx = left ? margin : canvasW - margin - boxW;
  const by = top ? margin : canvasH - margin - boxH;
  const x = bx + pad;
  const y = by + pad * 0.5 + fs * 1.3;
  const color = st.scaleColor;
  const alt = contrastOf(color);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.setLineDash([]);
  if (st.scaleBackground) {
    ctx.fillStyle = alt === '#ffffff' ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.6)';
    ctx.fillRect(bx, by, boxW, boxH);
  }
  const segs = Math.max(1, Math.round(st.scaleSegments));
  for (let i = 0; i < segs; i++) {
    ctx.fillStyle = i % 2 === 0 ? color : alt;
    ctx.fillRect(x + (bar.px / segs) * i, y, bar.px / segs, h);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, k * 0.8);
  ctx.strokeRect(x, y, bar.px, h);
  ctx.fillStyle = color;
  // Without a background, a thin halo keeps the text legible on the map.
  const text = (str: string, tx: number, ty: number) => {
    if (!st.scaleBackground) {
      ctx.strokeStyle = alt;
      ctx.lineWidth = Math.max(2, fs * 0.25);
      ctx.lineJoin = 'round';
      ctx.strokeText(str, tx, ty);
    }
    ctx.fillText(str, tx, ty);
  };
  ctx.font = `${fs}px system-ui, sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  text('0', x - fs * 0.25, y - 3);
  ctx.textAlign = 'center';
  text(bar.label, x + bar.px, y - 3);
  if (st.scaleNote) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `${fs * 0.8}px system-ui, sans-serif`;
    text(t('Escala en el ecuador'), x, y + h + 4);
  }
  ctx.restore();
}
