/**
 * Draws the map plus every visible layer into an equirectangular canvas. The same picture is
 * shown on the flat view, used as the globe texture and downloaded as PNG.
 */
import { t } from './i18n';
import { iconPaths } from './map-icons';
import type { UV } from './geo';
import { pathLength, pointAlong, polygonArea, polygonCentroid, samplePath } from './geo';
import type { Dash, Item, LabelItem, Marker, Project, RegionItem, RouteItem } from './model';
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
}

export function renderComposite(ctx: Ctx, opts: RenderOptions): void {
  const { width: W, height: H } = opts;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (opts.image || !opts.noBackground) opts.onGroup?.('map-image', t('Mapa'));
  if (opts.image) ctx.drawImage(opts.image, 0, 0, W, H);
  else if (!opts.noBackground) {
    ctx.fillStyle = '#1b3a5c';
    ctx.fillRect(0, 0, W, H);
  }
  const s = W / REFERENCE_WIDTH;
  if (opts.project.settings.grid) {
    opts.onGroup?.('grid', t('Cuadrícula'));
    drawGraticule(ctx, W, H, opts.project.settings, s);
  }
  for (const layer of opts.project.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    opts.onGroup?.(layer.id, layer.name);
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    for (const item of layer.items) {
      if (opts.skip?.has(item.id)) continue;
      for (const off of wrapOffsets(item)) {
        ctx.save();
        ctx.translate(off * W, 0);
        drawItem(ctx, item, W, H, s, opts.project);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  if (opts.includeScale && opts.project.settings.showScale) opts.onGroup?.('scale', t('Escala'));
  if (opts.includeScale && opts.project.settings.showScale) drawScaleBar(ctx, W, H, opts.project, W, s);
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

/** Horizontal copies (in map widths) needed so an item crossing the antimeridian shows on both sides. */
export function wrapOffsets(item: Item): number[] {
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
  for (let k = -2; k <= 2; k++) if (max + k > 0 && min + k < 1) out.push(k);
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
): { left: number; right: number; h: number; textOffsetX: number } {
  ctx.save();
  ctx.font = labelFont(l, s);
  const text = labelDisplayText(l);
  const w = spacedWidth(ctx, text, l.spacing * s);
  ctx.restore();
  const h = l.size * s * 1.2;
  if (l.marker === 'none') return { left: -w / 2, right: w / 2, h, textOffsetX: 0 };
  const textOffsetX = l.size * s * 0.5 + w / 2 + 4 * s;
  return { left: -l.size * s * 0.5, right: textOffsetX + w / 2, h, textOffsetX };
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
  haloText(ctx, text, size, l.spacing * s, l.color, l.halo);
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
  if (info) {
    const { p, angle } = pointAlong(pts, 0.5);
    let ang = Math.atan2(Math.sin(angle) * H, Math.cos(angle) * W);
    if (ang > Math.PI / 2) ang -= Math.PI;
    if (ang < -Math.PI / 2) ang += Math.PI;
    ctx.translate(p.u * W, p.v * H);
    ctx.rotate(ang);
    ctx.translate(0, -(width + 10 * s));
    const size = 13 * s;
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
