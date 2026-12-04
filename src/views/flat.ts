import type { UV, XY } from '../geo';
import type { Project } from '../model';
import { drawDecorations, drawScaleBar, type Frame } from '../render';
import { mapBackground } from '../theme';
import type { Bounds, MapView, OverlayDrawer } from './types';

/** Flat (equirectangular) view with pan, zoom and horizontal wrap-around. */
export class FlatView implements MapView {
  readonly kind = 'flat' as const;
  readonly element: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  /** Screen pixels for the full map width. */
  mapW = 1000;
  /** Screen position of UV (0, 0). */
  ox = 0;
  oy = 0;
  private navEnabled = true;
  private active = true;
  private frame = 0;
  /**
   * Horizontal rotation of the map, in map widths [0, 1): the longitude shown at the left
   * edge. Lets you put the antimeridian in the middle and draw straight across it.
   */
  lonShift = 0;
  /** Called when the longitude in the middle of the view may have changed (turn, pan, zoom). */
  onShiftChange: (() => void) | null = null;
  private drag: { x: number; y: number; ox: number; oy: number; shift: number; id: number } | null = null;
  /** Fingers on the map, for pinch-zoom and two-finger pan. */
  private touches = new Map<number, { x: number; y: number }>();
  private pinch: { dist: number; mx: number; my: number } | null = null;

  constructor(
    container: HTMLElement,
    private getComposite: () => HTMLCanvasElement,
    private getProject: () => Project,
    private overlay: OverlayDrawer,
  ) {
    this.element = container;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view-canvas';
    this.canvas.dataset.testid = 'flat-canvas';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(container);
    this.canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onMove(e));
    this.canvas.addEventListener('pointerup', (e) => this.onUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.onUp(e));
    this.resize();
    this.fit();
  }

  private get dpr(): number {
    return window.devicePixelRatio || 1;
  }

  private get width(): number {
    return this.element.clientWidth;
  }

  private get height(): number {
    return this.element.clientHeight;
  }

  private resize(): void {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.requestRender();
  }

  /** Map width that shows the whole map. */
  private fitWidth(): number {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    // Tall, narrow screens (phones in portrait): a map fitted to the width would be a thin
    // strip. Make it fill most of the height instead; drag sideways to see the rest.
    return h > w * 1.2 ? Math.min(h * 0.75 * 2, w * 3) : Math.min(w * 0.96, h * 0.96 * 2);
  }

  fit(): void {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    this.mapW = this.fitWidth();
    this.ox = (w - this.mapW) / 2;
    this.oy = (h - this.mapW / 2) / 2;
    this.requestRender();
    this.onShiftChange?.();
  }

  zoomAt(x: number, y: number, factor: number): void {
    const newW = Math.min(this.width * 40, Math.max(this.width * 0.3, this.mapW * factor));
    const f = newW / this.mapW;
    this.ox = x - (x - this.ox) * f;
    this.oy = y - (y - this.oy) * f;
    this.mapW = newW;
    this.clampPan();
    this.requestRender();
    this.onShiftChange?.();
  }

  private clampPan(): void {
    const mapH = this.mapW / 2;
    const h = this.height;
    if (mapH <= h) this.oy = (h - mapH) / 2;
    else this.oy = Math.min(0, Math.max(h - mapH, this.oy));
    // Keep ox in one period so coordinates stay small.
    this.ox = ((this.ox % this.mapW) + this.mapW) % this.mapW - this.mapW;
    if (this.mapW <= this.width) this.ox = (this.width - this.mapW) / 2;
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private pinchState(): { dist: number; mx: number; my: number } {
    const [a, b] = [...this.touches.values()];
    return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }

  private onDown(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') {
      this.touches.set(e.pointerId, this.local(e));
      if (this.touches.size === 2) {
        // Second finger: pinch-zoom and pan with two fingers (works while editing too).
        this.drag = null;
        this.pinch = this.pinchState();
        return;
      }
    }
    if (!this.navEnabled || e.button !== 0) return;
    this.drag = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy, shift: this.lonShift, id: e.pointerId };
  }

  private onMove(e: PointerEvent): void {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, this.local(e));
    if (this.pinch && this.touches.size >= 2) {
      const now = this.pinchState();
      this.ox += now.mx - this.pinch.mx;
      this.oy += now.my - this.pinch.my;
      this.zoomAt(now.mx, now.my, now.dist / this.pinch.dist);
      this.pinch = now;
      return;
    }
    if (!this.drag || e.pointerId !== this.drag.id) return;
    if (!this.navEnabled) {
      this.drag = null;
      return;
    }
    this.ox = this.drag.ox + (e.clientX - this.drag.x);
    this.oy = this.drag.oy + (e.clientY - this.drag.y);
    if (this.mapW <= this.width) {
      // Whole map visible: dragging sideways rotates the map around the planet instead.
      this.ox = this.drag.ox;
      this.setLonShift(this.drag.shift - (e.clientX - this.drag.x) / this.mapW);
    }
    const period = this.mapW;
    if (this.mapW > this.width) this.ox = ((this.ox % period) + period) % period - period;
    const mapH = this.mapW / 2;
    if (mapH <= this.height) this.oy = (this.height - mapH) / 2;
    else this.oy = Math.min(0, Math.max(this.height - mapH, this.oy));
    this.requestRender();
    // Zoomed in, dragging pans instead of turning the map: the centre moves all the same.
    if (!this.fitsWidth()) this.onShiftChange?.();
  }

  private onUp(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    if (this.drag && e.pointerId === this.drag.id) this.drag = null;
  }

  setLonShift(shift: number): void {
    const s = ((shift % 1) + 1) % 1;
    const norm = Math.abs(s - 1) < 1e-9 ? 0 : s;
    if (norm === this.lonShift) return;
    this.lonShift = norm;
    this.requestRender();
    this.onShiftChange?.();
  }

  /**
   * Longitude (degrees, -180…180] in the middle of the view. With the whole map in view it
   * depends only on the turn (`lonShift`); zoomed in, also on how far the map was dragged.
   */
  get centreLon(): number {
    const u = this.fitsWidth() ? 0.5 + this.lonShift : (this.width / 2 - this.ox) / this.mapW + this.lonShift;
    const lon = ((((u - 0.5) * 360) % 360) + 360) % 360;
    return lon > 180 ? lon - 360 : lon;
  }

  /** Puts a longitude in the middle of the view: turns the whole map, or pans when zoomed in. */
  setCentreLon(lon: number): void {
    if (this.fitsWidth()) {
      this.setLonShift(lon / 360);
      return;
    }
    this.lonShift = 0;
    this.ox = this.width / 2 - (0.5 + lon / 360) * this.mapW;
    this.clampPan();
    this.requestRender();
    this.onShiftChange?.();
  }

  focus(b: Bounds): void {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    // A name is a point, a region may be tiny: show what is around them too.
    const du = Math.max(b.u1 - b.u0, 0.12);
    const dv = Math.max(b.v1 - b.v0, 0.2);
    this.mapW = Math.min(w * 40, Math.max(this.fitWidth(), Math.min((w * 0.7) / du, (h * 0.7 * 2) / dv)));
    const cu = (b.u0 + b.u1) / 2;
    const cv = (b.v0 + b.v1) / 2;
    if (this.fitsWidth()) {
      // The whole map fits: turn it so the item is in the middle.
      this.lonShift = (((cu - 0.5) % 1) + 1) % 1;
      this.ox = (w - this.mapW) / 2;
    } else {
      this.lonShift = 0;
      this.ox = w / 2 - cu * this.mapW;
    }
    this.oy = h / 2 - (cv * this.mapW) / 2;
    this.clampPan();
    this.requestRender();
    this.onShiftChange?.();
  }

  screenToUV(x: number, y: number): UV | null {
    const t = (x - this.ox) / this.mapW;
    const v = (y - this.oy) / (this.mapW / 2);
    if (v < 0 || v > 1) return null;
    if (this.fitsWidth() && (t < 0 || t > 1)) return null;
    return { u: t + this.lonShift, v };
  }

  uvToScreen(p: UV, refU?: number, copy = 0): XY | null {
    const ref = refU ?? p.u;
    // Copy of the map (whole turns) that puts `ref` on the visible map / nearest the centre.
    const k = this.fitsWidth()
      ? -Math.floor(ref - this.lonShift)
      : Math.round((this.width / 2 - (this.ox + (ref - this.lonShift) * this.mapW)) / this.mapW);
    return { x: this.ox + (p.u - this.lonShift + k + copy) * this.mapW, y: this.oy + p.v * (this.mapW / 2) };
  }

  /**
   * Where the title and legend go on screen: the map as it would be exported when all of it is
   * in view; zoomed in, the part of it in view.
   */
  decorationFrame(): Frame {
    const mapH = this.mapW / 2;
    if (this.fitsWidth()) return { x: this.ox, y: this.oy, w: this.mapW, h: mapH };
    const top = Math.max(0, this.oy);
    return { x: 0, y: top, w: this.width, h: Math.min(this.height, this.oy + mapH) - top };
  }

  /** True when the whole map width is visible (no tiling). */
  fitsWidth(): boolean {
    return this.mapW <= this.width;
  }

  /**
   * Always one map width either side too. Zoomed in, the copy chosen for an item (around its
   * first point) may be off screen while the part of it in view is on the next copy: a large
   * region's handles disappeared when zooming in on its far side.
   */
  copies(): number[] {
    return [-1, 0, 1];
  }

  setNavigationEnabled(enabled: boolean): void {
    this.navEnabled = enabled;
    if (!enabled) this.drag = null;
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.resize();
      this.requestRender();
    }
  }

  textureChanged(): void {
    this.requestRender();
  }

  requestRender(): void {
    if (this.frame || !this.active) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw(): void {
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = mapBackground();
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const comp = this.getComposite();
    const mapH = this.mapW / 2;
    ctx.imageSmoothingQuality = 'high';
    const base = this.ox - this.lonShift * this.mapW;
    if (this.fitsWidth()) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(this.ox, this.oy, this.mapW, mapH);
      ctx.clip();
      ctx.drawImage(comp, base, this.oy, this.mapW, mapH);
      if (this.lonShift > 0) ctx.drawImage(comp, base + this.mapW, this.oy, this.mapW, mapH);
      ctx.restore();
    } else {
      const start = ((base % this.mapW) + this.mapW) % this.mapW - this.mapW;
      for (let x = start; x < this.width; x += this.mapW) ctx.drawImage(comp, x, this.oy, this.mapW, mapH);
    }
    ctx.save();
    if (this.fitsWidth()) {
      // Paths that cross the map edge continue on the other side, never outside the map.
      ctx.beginPath();
      ctx.rect(this.ox, this.oy, this.mapW, mapH);
      ctx.clip();
    }
    this.overlay(ctx, this);
    ctx.restore();
    const project = this.getProject();
    drawDecorations(ctx, project, this.decorationFrame());
    // drawScaleBar works in raw canvas pixels, so feed it device-pixel sizes.
    if (project.settings.showScale) drawScaleBar(ctx, this.width * dpr, this.height * dpr, project, this.mapW * dpr, dpr);
  }
}
