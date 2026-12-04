/**
 * Map export as SVG, to keep working on it in Inkscape or Illustrator. The map is drawn by the
 * same code as on screen (`renderComposite`) on a stand-in for the canvas that writes SVG
 * elements instead of pixels, so both look the same. Each layer is a group (an Inkscape
 * layer), with the base image and the grid in their own groups. Text stays text.
 */
import { googleFamily, googleFontCssUrl } from './fonts';
import { pathCommands } from './map-icons';
import type { Project } from './model';
import { areaHeight, renderComposite, type MapArea } from './render';

type Matrix = [number, number, number, number, number, number];

interface State {
  m: Matrix;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  dash: number[];
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** SVG paint and opacity for a canvas colour ("rgba(…)" is split for editors that lack it). */
function paint(color: string): { color: string; opacity: number } {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i.exec(color.trim());
  if (m) return { color: `rgb(${m[1]},${m[2]},${m[3]})`, opacity: Number(m[4]) };
  return { color, opacity: 1 };
}

const BASELINE: Partial<Record<CanvasTextBaseline, string>> = {
  middle: 'central',
  top: 'text-before-edge',
  hanging: 'hanging',
  bottom: 'text-after-edge',
  ideographic: 'ideographic',
};

const ANCHOR: Partial<Record<CanvasTextAlign, string>> = { center: 'middle', right: 'end', end: 'end' };

/**
 * The part of CanvasRenderingContext2D the map renderer uses, writing SVG. Paths are kept in
 * page coordinates (transformed as they are built, as a canvas does); text and icons carry
 * their transform.
 */
export class SvgContext {
  private st: State = {
    m: [1, 0, 0, 1, 0, 0],
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    dash: [],
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
  };
  private stack: State[] = [];
  private path = '';
  private body: string[] = [];
  private groupOpen = false;
  private measurer = document.createElement('canvas').getContext('2d')!;
  /** Fonts used, for the Google Fonts stylesheet. */
  readonly fonts = new Set<string>();

  constructor(
    readonly width: number,
    readonly height: number,
  ) {}

  // ---------------------------------------------------------------- state
  get fillStyle(): string { return this.st.fillStyle; }
  set fillStyle(v: string) { this.st.fillStyle = String(v); }
  get strokeStyle(): string { return this.st.strokeStyle; }
  set strokeStyle(v: string) { this.st.strokeStyle = String(v); }
  get lineWidth(): number { return this.st.lineWidth; }
  set lineWidth(v: number) { this.st.lineWidth = v; }
  get lineCap(): CanvasLineCap { return this.st.lineCap; }
  set lineCap(v: CanvasLineCap) { this.st.lineCap = v; }
  get lineJoin(): CanvasLineJoin { return this.st.lineJoin; }
  set lineJoin(v: CanvasLineJoin) { this.st.lineJoin = v; }
  get globalAlpha(): number { return this.st.globalAlpha; }
  set globalAlpha(v: number) { this.st.globalAlpha = v; }
  get font(): string { return this.st.font; }
  set font(v: string) { this.st.font = v; }
  get textAlign(): CanvasTextAlign { return this.st.textAlign; }
  set textAlign(v: CanvasTextAlign) { this.st.textAlign = v; }
  get textBaseline(): CanvasTextBaseline { return this.st.textBaseline; }
  set textBaseline(v: CanvasTextBaseline) { this.st.textBaseline = v; }

  save(): void {
    this.stack.push({ ...this.st, m: [...this.st.m] as Matrix, dash: [...this.st.dash] });
  }

  restore(): void {
    const s = this.stack.pop();
    if (s) this.st = s;
  }

  setLineDash(d: number[]): void {
    this.st.dash = [...d];
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.st.m = [a, b, c, d, e, f];
  }

  private multiply(a2: number, b2: number, c2: number, d2: number, e2: number, f2: number): void {
    const [a, b, c, d, e, f] = this.st.m;
    this.st.m = [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f];
  }

  translate(x: number, y: number): void {
    this.multiply(1, 0, 0, 1, x, y);
  }

  scale(x: number, y: number): void {
    this.multiply(x, 0, 0, y, 0, 0);
  }

  rotate(a: number): void {
    const c = Math.cos(a);
    const s = Math.sin(a);
    this.multiply(c, s, -s, c, 0, 0);
  }

  /** Size factor of the current transform (rotation and uniform scale only). */
  private get k(): number {
    const [a, b, c, d] = this.st.m;
    return Math.sqrt(Math.abs(a * d - b * c));
  }

  private pt(x: number, y: number): string {
    const [a, b, c, d, e, f] = this.st.m;
    return `${fmt(a * x + c * y + e)} ${fmt(b * x + d * y + f)}`;
  }

  // ---------------------------------------------------------------- paths
  beginPath(): void {
    this.path = '';
  }

  moveTo(x: number, y: number): void {
    this.path += `M${this.pt(x, y)}`;
  }

  lineTo(x: number, y: number): void {
    this.path += `${this.path ? 'L' : 'M'}${this.pt(x, y)}`;
  }

  closePath(): void {
    this.path += 'Z';
  }

  rect(x: number, y: number, w: number, h: number): void {
    this.path += `M${this.pt(x, y)}L${this.pt(x + w, y)}L${this.pt(x + w, y + h)}L${this.pt(x, y + h)}Z`;
  }

  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false): void {
    const full = Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6;
    const R = fmt(r * this.k);
    const at = (a: number) => this.pt(x + r * Math.cos(a), y + r * Math.sin(a));
    this.path += `${this.path ? 'L' : 'M'}${at(a0)}`;
    if (full) {
      // Two half circles: one SVG arc can't be a whole circle.
      this.path += `A${R} ${R} 0 1 1 ${at(a0 + Math.PI)}A${R} ${R} 0 1 1 ${at(a0)}`;
      return;
    }
    let sweep = ccw ? a0 - a1 : a1 - a0;
    sweep = ((sweep % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    this.path += `A${R} ${R} 0 ${sweep > Math.PI ? 1 : 0} ${ccw ? 0 : 1} ${at(a1)}`;
  }

  // ------------------------------------------------------------- painting
  private alpha(extra = 1): string {
    const a = this.st.globalAlpha * extra;
    return a < 1 ? ` opacity="${fmt(a)}"` : '';
  }

  private strokeAttrs(width: number): string {
    const p = paint(this.st.strokeStyle);
    let s = ` fill="none" stroke="${esc(p.color)}" stroke-width="${fmt(width)}" stroke-linecap="${this.st.lineCap}" stroke-linejoin="${this.st.lineJoin}"`;
    if (p.opacity < 1) s += ` stroke-opacity="${fmt(p.opacity)}"`;
    const scale = width / Math.max(1e-9, this.st.lineWidth);
    if (this.st.dash.length) s += ` stroke-dasharray="${this.st.dash.map((d) => fmt(Math.max(d * scale, 0.01))).join(' ')}"`;
    return s;
  }

  private fillAttrs(): string {
    const p = paint(this.st.fillStyle);
    return ` fill="${esc(p.color)}"${p.opacity < 1 ? ` fill-opacity="${fmt(p.opacity)}"` : ''}`;
  }

  fill(): void {
    if (this.path) this.body.push(`<path d="${this.path}"${this.fillAttrs()}${this.alpha()}/>`);
  }

  /** Without a path: the current one. With one (an icon), drawn with the current transform. */
  stroke(path?: Path2D): void {
    if (path) {
      const d = pathCommands(path);
      if (d) this.body.push(`<path d="${esc(d)}" transform="matrix(${this.st.m.map(fmt).join(' ')})"${this.strokeAttrs(this.st.lineWidth)}${this.alpha()}/>`);
      return;
    }
    if (this.path) this.body.push(`<path d="${this.path}"${this.strokeAttrs(this.st.lineWidth * this.k)}${this.alpha()}/>`);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const saved = this.path;
    this.path = '';
    this.rect(x, y, w, h);
    this.fill();
    this.path = saved;
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    const saved = this.path;
    this.path = '';
    this.rect(x, y, w, h);
    this.stroke();
    this.path = saved;
  }

  clearRect(): void {
    // The SVG starts empty.
  }

  /** drawImage(image, x, y, w, h) or, with a source rectangle, (image, sx, sy, sw, sh, x, y, w, h). */
  drawImage(image: CanvasImageSource, ...args: number[]): void {
    const [x, y, w, h] = args.length >= 8 ? args.slice(4) : args;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * this.k));
    c.height = Math.max(1, Math.round(h * this.k));
    const cc = c.getContext('2d')!;
    if (args.length >= 8) cc.drawImage(image, args[0], args[1], args[2], args[3], 0, 0, c.width, c.height);
    else cc.drawImage(image, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.92);
    this.body.push(`<image href="${url}" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" transform="matrix(${this.st.m.map(fmt).join(' ')})" preserveAspectRatio="none"${this.alpha()}/>`);
  }

  // ----------------------------------------------------------------- text
  measureText(text: string): TextMetrics {
    this.measurer.font = this.st.font;
    return this.measurer.measureText(text);
  }

  /** The halo just drawn, so the same text filled next becomes one element. */
  private lastStroke: { key: string; index: number; attrs: string } | null = null;

  private textKey(text: string, x: number, y: number): string {
    return [text, x, y, this.st.m.join(','), this.st.font, this.st.textAlign, this.st.textBaseline].join('|');
  }

  private text(text: string, x: number, y: number, attrs: string): void {
    if (!text.trim()) return;
    // The family is what follows the size ("bold 24px "Cinzel", serif").
    const family = /\d(?:\.\d+)?px\s+(.+)$/.exec(this.st.font)?.[1];
    if (family) this.fonts.add(family);
    const anchor = ANCHOR[this.st.textAlign];
    const base = BASELINE[this.st.textBaseline];
    this.body.push(
      `<text x="${fmt(x)}" y="${fmt(y)}" transform="matrix(${this.st.m.map(fmt).join(' ')})" style="font: ${esc(this.st.font)}; white-space: pre"` +
        `${anchor ? ` text-anchor="${anchor}"` : ''}${base ? ` dominant-baseline="${base}"` : ''}${attrs}${this.alpha()}>${esc(text)}</text>`,
    );
  }

  /** Filling the text whose halo was just drawn: one element, the halo painted under the fill. */
  fillText(text: string, x: number, y: number): void {
    const last = this.lastStroke;
    this.lastStroke = null;
    if (last && last.key === this.textKey(text, x, y) && last.index === this.body.length - 1) {
      this.body.pop();
      this.text(text, x, y, `${this.fillAttrs()}${last.attrs.replace(' fill="none"', '')} paint-order="stroke"`);
      return;
    }
    this.text(text, x, y, this.fillAttrs());
  }

  strokeText(text: string, x: number, y: number): void {
    const attrs = this.strokeAttrs(this.st.lineWidth);
    this.text(text, x, y, attrs);
    this.lastStroke = { key: this.textKey(text, x, y), index: this.body.length - 1, attrs };
  }

  // --------------------------------------------------------------- groups
  /** Starts a named group (an Inkscape layer); everything drawn next goes in it. */
  group(id: string, name: string): void {
    this.endGroup();
    this.body.push(`<g id="${esc(id)}" inkscape:groupmode="layer" inkscape:label="${esc(name)}">`);
    this.groupOpen = true;
  }

  private endGroup(): void {
    if (this.groupOpen) this.body.push('</g>');
    this.groupOpen = false;
  }

  toString(): string {
    this.endGroup();
    const google = [...this.fonts].map(googleFamily).filter((f): f is string => !!f);
    const style = google.length ? `<style>${[...new Set(google)].map((f) => `@import url("${esc(googleFontCssUrl(f))}");`).join('')}</style>` : '';
    return (
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}">\n` +
      `${style}<defs><clipPath id="map-clip"><rect width="${this.width}" height="${this.height}"/></clipPath></defs>\n` +
      `<g clip-path="url(#map-clip)">\n${this.body.join('\n')}\n</g>\n</svg>\n`
    );
  }
}

/**
 * The flat map as SVG text. `image: false` leaves the base map out (just the drawing, for
 * putting over the image elsewhere).
 */
export function renderMapSvg(project: Project, image: CanvasImageSource | null, width: number, withImage = true, area?: MapArea): string {
  const height = area ? areaHeight(width, area) : Math.round(width / 2);
  const svg = new SvgContext(width, height);
  renderComposite(svg as unknown as CanvasRenderingContext2D, {
    width,
    height,
    image: withImage ? image : null,
    noBackground: !withImage,
    project,
    includeScale: true,
    onGroup: (id, name) => svg.group(id, name),
    area,
  });
  return svg.toString();
}
