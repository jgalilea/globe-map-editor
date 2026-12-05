/**
 * What is drawn over the map, not on it: the title, the legend and the scale bar. Placed in a
 * frame (an export, or the map as seen on screen) and sized for it.
 */
import { t } from '../i18n';
import { ALL_MARKERS } from '../map-icons';
import type { Dash, Marker, Project } from '../model';
import { LABEL_PRESETS } from '../model';
import { resolveUnit, scaleBar } from '../units';
import { REFERENCE_WIDTH, contrastOf, drawMarker, setDash } from './style';
import { haloText } from './text';

type Ctx = CanvasRenderingContext2D;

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

