/**
 * Draws the map plus every visible layer into an equirectangular canvas. The same picture is
 * shown on the flat view, used as the globe texture and downloaded as PNG.
 */
import { t } from '../i18n';
import type { UV } from '../geo';
import { pathLength, pointAlong, polygonArea, polygonCentroid, samplePath } from '../geo';
import type { Item, LabelItem, MapArea, Project, RegionItem, RouteItem } from '../model';
import { formatArea, formatDistance, formatDuration, resolveUnit, travelDays } from '../units';
import { drawDecorations, drawScaleBar } from './decorations';
import { REFERENCE_WIDTH, contrastOf, drawMarker, setDash } from './style';
import { arcBox, arcLayout, haloLeft, haloText, lettersWidth, pathTextLayout, placedText, spacedWidth } from './text';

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
