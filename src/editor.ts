import { t } from './i18n';
import type { UV, XY } from './geo';
import { clampV, densify, distToSegment, pathLength, pointInPolygon, polygonArea, polygonCentroid, samplePath, unwrapNear, uvDistance, wrapU } from './geo';
import type { Item, LabelPreset, Project, RegionItem } from './model';
import { addItem, findItem, findLayer, newLabel, newRegion, newRoute } from './model';
import { REFERENCE_WIDTH, measureLabel, measureRegionLabel, regionLabelAt } from './render';
import { formatArea, formatDistance, resolveUnit } from './units';
import type { MapView } from './views/types';
import { wandRegion, type Pixels, type WandOptions } from './wand';

export type Tool = 'select' | 'label' | 'route' | 'region' | 'wand' | 'measure';

export interface EditorHost {
  readonly project: Project;
  activeLayerId: string | null;
  compositeWidth(): number;
  /** Live update while dragging (no undo entry). */
  changed(): void;
  /** Finished change: adds an undo entry and refreshes everything. */
  commit(): void;
  selectionChanged(): void;
  toolChanged(): void;
  measureChanged(): void;
  cursorMoved(uv: UV | null): void;
  redrawOverlay(): void;
  /** Pixels of the base map image, for the magic wand. */
  imagePixels(): Pixels | null;
  notify(message: string, error?: boolean): void;
}

type Handle = { kind: 'vertex' | 'mid' | 'label'; index: number; at: XY };

interface Drag {
  /** `name`: a region's name, moved on its own (`original` holds where it was). */
  kind: 'vertex' | 'mid' | 'label' | 'move' | 'name';
  itemId: string;
  index: number;
  startUV: UV;
  original: UV[];
  inserted: boolean;
  moved: boolean;
}

const HANDLE_R = 7;
const CLICK_SLOP = 5;
/** Touch: bigger handles and more room for a finger that moves a little while tapping. */
const TOUCH_HANDLE_R = 11;
const TOUCH_HIT_R = 22;
const TOUCH_CLICK_SLOP = 12;
/** Touch and hold a vertex this long to delete it (the touch version of Alt+click). */
const LONG_PRESS_MS = 600;

export class Editor {
  tool: Tool = 'select';
  selectedId: string | null = null;
  drawing: UV[] = [];
  measure: UV[] = [];
  labelPreset: LabelPreset = 'city';
  wandOptions: WandOptions = { tolerance: 50, detail: 3, fillHoles: true, maxPoints: 200 };
  hover: { view: MapView; uv: UV | null; x: number; y: number } | null = null;
  private drag: Drag | null = null;
  private down: { x: number; y: number; view: MapView; id: number } | null = null;
  private measureCtx: CanvasRenderingContext2D;
  /** Horizontal map copy currently drawn / hit-tested (see MapView.copies). */
  private copy = 0;
  /** Whole turns subtracted from flat-view clicks of the path being drawn. */
  private drawShift = 0;

  constructor(private host: EditorHost) {
    this.measureCtx = document.createElement('canvas').getContext('2d')!;
  }

  private scr(view: MapView, p: UV, refU?: number): XY | null {
    return view.uvToScreen(p, refU, this.copy);
  }

  /** Runs `fn` once per horizontal copy of the view; stops at the first truthy result. */
  private eachCopy<T>(view: MapView, fn: () => T): T | undefined {
    const saved = this.copy;
    try {
      for (const c of view.copies()) {
        this.copy = c;
        const r = fn();
        if (r) return r;
      }
    } finally {
      this.copy = saved;
    }
    return undefined;
  }

  get project(): Project {
    return this.host.project;
  }

  attach(view: MapView): void {
    const el = view.element;
    const local = (e: PointerEvent | MouseEvent): XY => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    el.addEventListener('pointerdown', (e) => this.onDown(view, local(e), e), { capture: true });
    el.addEventListener('pointermove', (e) => this.onMove(view, local(e), e), { capture: true });
    el.addEventListener('pointerup', (e) => this.onUp(view, local(e), e), { capture: true });
    el.addEventListener(
      'pointercancel',
      (e) => {
        this.pointers.delete(e.pointerId);
        this.down = null;
        this.endDrag(view);
      },
      { capture: true },
    );
    el.addEventListener('pointerleave', () => {
      this.hover = null;
      this.host.cursorMoved(null);
      this.host.redrawOverlay();
    });
    el.addEventListener('contextmenu', (e) => {
      if (this.drawing.length) {
        e.preventDefault();
        this.finishDrawing();
      }
    });
  }

  // ------------------------------------------------------------------ tools

  setTool(tool: Tool): void {
    if (this.tool === tool) return;
    if (this.drawing.length) this.finishDrawing();
    this.tool = tool;
    if (tool !== 'measure') this.measure = [];
    this.host.measureChanged();
    this.host.toolChanged();
    this.host.redrawOverlay();
  }

  select(id: string | null): void {
    this.selectedId = id;
    if (id) {
      const found = findItem(this.project, id);
      if (found) this.host.activeLayerId = found.layer.id;
    }
    this.host.selectionChanged();
    this.host.redrawOverlay();
  }

  get selected(): Item | null {
    return this.selectedId ? findItem(this.project, this.selectedId)?.item ?? null : null;
  }

  /** Esc: cancel drawing, then clear measure, then deselect. */
  escape(): void {
    if (this.drawing.length) this.drawing = [];
    else if (this.measure.length) {
      this.measure = [];
      this.host.measureChanged();
    } else if (this.selectedId) this.select(null);
    else this.setTool('select');
    this.host.redrawOverlay();
  }

  /** Points of the route/region being drawn (for the on-screen Finish/Cancel buttons). */
  get drawingCount(): number {
    return this.drawing.length;
  }

  /** Removes the last point of the path being drawn (or of the measurement). */
  undoPoint(): void {
    if (this.drawing.length) this.drawing.pop();
    else if (this.measure.length) {
      this.measure.pop();
      this.host.measureChanged();
    }
    this.host.redrawOverlay();
  }

  cancelDrawing(): void {
    this.drawing = [];
    this.host.redrawOverlay();
  }

  // ----------------------------------------------------------- creating items

  addLabelAt(uv: UV, text?: string): Item {
    const label = newLabel(wrapU(uv.u), clampV(uv.v), text, this.labelPreset);
    const layer = addItem(this.project, label, this.host.activeLayerId);
    this.host.activeLayerId = layer.id;
    this.selectedId = label.id;
    this.host.commit();
    this.host.selectionChanged();
    return label;
  }

  /**
   * Adds a point to the path being drawn. On the flat map points follow what you see: the
   * line goes straight across the map. On the globe (or without a view) they take the
   * shortest way, which may cross the antimeridian.
   */
  addPoint(uv: UV, view?: MapView): void {
    const p = { u: uv.u, v: clampV(uv.v) };
    const list = this.tool === 'measure' ? this.measure : this.drawing;
    if (!list.length) {
      this.drawShift = Math.floor(p.u);
      list.push({ u: p.u - this.drawShift, v: p.v });
    } else if (view?.kind === 'flat') list.push({ u: this.flatU(view, list[list.length - 1], p), v: p.v });
    else list.push(unwrapNear(list[list.length - 1], p));
    if (this.tool === 'measure') this.host.measureChanged();
    this.host.redrawOverlay();
  }

  /**
   * `u` of a new point on the flat map: the previous point's `u` plus the horizontal distance
   * between the two as they are drawn now. The flat map repeats sideways, and after panning or
   * turning it the click may fall on another copy of the map than the one the previous point
   * is drawn on: taking the click's own `u` put the point a whole map width away.
   */
  private flatU(view: MapView, prev: UV, p: UV): number {
    const a = view.uvToScreen(prev);
    const b = view.uvToScreen(p);
    const next = view.uvToScreen(p, p.u, 1);
    if (!a || !b || !next || next.x === b.x) return unwrapNear(prev, p).u;
    return prev.u + (b.x - a.x) / (next.x - b.x);
  }

  finishDrawing(): Item | null {
    const pts = this.drawing;
    this.drawing = [];
    const kind = this.tool === 'route' ? 'route' : this.tool === 'region' ? 'region' : null;
    if (!kind || pts.length < (kind === 'route' ? 2 : 3)) {
      this.host.redrawOverlay();
      return null;
    }
    const item = kind === 'route' ? newRoute(pts, t('Ruta {0}', this.countKind('route') + 1)) : this.makeRegion(pts);
    const layer = addItem(this.project, item, this.host.activeLayerId);
    this.host.activeLayerId = layer.id;
    this.tool = 'select';
    this.selectedId = item.id;
    this.host.commit();
    this.host.toolChanged();
    this.host.selectionChanged();
    this.host.redrawOverlay();
    return item;
  }

  /** A region styled as a continent when the active layer is a continents layer. */
  private makeRegion(points: UV[]): Item {
    const active = this.host.activeLayerId ? findLayer(this.project, this.host.activeLayerId) : undefined;
    const continent = !!active && active.type === 'regions' && /contin/i.test(active.name);
    const n = this.countKind('region') + 1;
    return newRegion(points, continent ? t('Continente {0}', n) : t('Región {0}', n), continent);
  }

  /** Magic wand: a region that follows the borders drawn in the image around `uv`. */
  wandAt(uv: UV): Item | null {
    const pixels = this.host.imagePixels();
    if (!pixels) return null;
    const res = wandRegion(pixels, uv, this.wandOptions);
    if (!res) {
      this.host.notify(t('No se encontró ninguna zona en ese punto. Prueba a subir la tolerancia.'), true);
      return null;
    }
    if (res.coverage > 0.85) {
      this.host.notify(t('La selección ocupa casi todo el mapa. Baja la tolerancia para que se detenga en los bordes.'), true);
      return null;
    }
    const item = this.makeRegion(res.points);
    const layer = addItem(this.project, item, this.host.activeLayerId);
    this.host.activeLayerId = layer.id;
    this.selectedId = item.id;
    this.host.commit();
    this.host.selectionChanged();
    this.host.redrawOverlay();
    this.host.notify(t('Región creada con {0} vértices. Puedes ajustar sus puntos con «Seleccionar».', res.points.length));
    return item;
  }

  private countKind(kind: Item['kind']): number {
    return this.project.layers.reduce((n, l) => n + l.items.filter((i) => i.kind === kind).length, 0);
  }

  deleteSelected(): boolean {
    if (!this.selectedId) return false;
    const found = findItem(this.project, this.selectedId);
    if (!found) return false;
    found.layer.items.splice(found.index, 1);
    this.selectedId = null;
    this.host.commit();
    this.host.selectionChanged();
    return true;
  }

  removeVertex(itemId: string, index: number): boolean {
    const item = findItem(this.project, itemId)?.item;
    if (!item || item.kind === 'label') return false;
    const min = item.kind === 'route' ? 2 : 3;
    if (item.points.length <= min) return false;
    item.points.splice(index, 1);
    this.host.commit();
    return true;
  }

  // ------------------------------------------------------------- measuring

  measureInfo(): { pathKm: number; directKm: number; areaKm2: number; text: string } | null {
    if (this.measure.length < 2) return null;
    const R = this.project.settings.radiusKm;
    const unit = resolveUnit(this.project.settings);
    const pathKm = pathLength(this.measure, false, R);
    const directKm = uvDistance(this.measure[0], this.measure[this.measure.length - 1], R);
    const areaKm2 = this.measure.length >= 3 ? polygonArea(this.measure, R) : 0;
    let text = t('Recorrido: {0}', formatDistance(pathKm, unit));
    if (this.measure.length > 2) text += t(' · En línea recta (ortodrómica): {0}', formatDistance(directKm, unit));
    else text += t(' (ortodrómica: {0})', formatDistance(directKm, unit));
    if (areaKm2 > 0) text += t(' · Área encerrada: {0}', formatArea(areaKm2, unit));
    return { pathKm, directKm, areaKm2, text };
  }

  // ----------------------------------------------------------- hit testing

  /** Map pixels → screen pixels around a point (works for both views). */
  private screenScale(view: MapView, p: UV): number {
    const a = this.scr(view, p, p.u);
    const q = { u: p.u, v: p.v < 0.5 ? p.v + 0.004 : p.v - 0.004 };
    const b = this.scr(view, q, p.u);
    if (!a || !b) return 0;
    const W = this.host.compositeWidth();
    return Math.hypot(a.x - b.x, a.y - b.y) / (0.004 * (W / 2));
  }

  private screenPath(view: MapView, pts: UV[], refU: number): Array<XY | null> {
    return densify(pts, 0.01).map((p) => this.scr(view, p, refU));
  }

  handlesFor(view: MapView, item: Item): Handle[] {
    if (item.kind === 'label') {
      const at = this.scr(view, item);
      return at ? [{ kind: 'label', index: 0, at }] : [];
    }
    const ref = item.points[0].u;
    const out: Handle[] = [];
    const pts = item.points;
    const segs = item.kind === 'region' ? pts.length : pts.length - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i];
      const b = unwrapNear(a, pts[(i + 1) % pts.length]);
      const at = this.scr(view, { u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 }, ref);
      if (at) out.push({ kind: 'mid', index: i, at });
    }
    pts.forEach((p, i) => {
      const at = this.scr(view, p, ref);
      if (at) out.push({ kind: 'vertex', index: i, at });
    });
    return out;
  }

  private hitHandle(view: MapView, pos: XY): Handle | null {
    const item = this.selected;
    if (!item) return null;
    // The nearest handle wins, so close vertices never hide the mid-point between them; on a
    // tie the vertex (listed last).
    return (
      this.eachCopy(view, () => {
        const r = this.coarse ? TOUCH_HIT_R : HANDLE_R + 3;
        let best: Handle | null = null;
        let bestD = r;
        for (const h of this.handlesFor(view, item)) {
          const d = Math.hypot(h.at.x - pos.x, h.at.y - pos.y);
          if (d <= bestD) {
            best = h;
            bestD = d;
          }
        }
        return best;
      }) ?? null
    );
  }

  hitItem(view: MapView, pos: XY, uv: UV | null): Item | null {
    const layers = this.project.layers;
    for (let li = layers.length - 1; li >= 0; li--) {
      const layer = layers[li];
      if (!layer.visible) continue;
      for (let ii = layer.items.length - 1; ii >= 0; ii--) {
        const item = layer.items[ii];
        if (this.eachCopy(view, () => this.hitsItem(view, item, pos, uv))) return item;
      }
    }
    return null;
  }

  /** Screen box of a region's name (and area), or null when it shows no text or is out of view. */
  private regionNameBox(view: MapView, item: RegionItem): { x0: number; y0: number; x1: number; y1: number } | null {
    const box = measureRegionLabel(this.measureCtx, item, this.project, this.host.compositeWidth() / REFERENCE_WIDTH);
    if (!box) return null;
    const c = regionLabelAt(item);
    const at = this.scr(view, c, item.points[0].u);
    const k = this.screenScale(view, c);
    if (!at || !k) return null;
    return { x0: at.x - (box.w * k) / 2 - 4, x1: at.x + (box.w * k) / 2 + 4, y0: at.y + box.top * k - 3, y1: at.y + box.bottom * k + 3 };
  }

  private hitsRegionName(view: MapView, item: RegionItem, pos: XY): boolean {
    const b = this.regionNameBox(view, item);
    return !!b && pos.x >= b.x0 && pos.x <= b.x1 && pos.y >= b.y0 && pos.y <= b.y1;
  }

  private hitsItem(view: MapView, item: Item, pos: XY, uv: UV | null): boolean {
    // A region's name selects it too, even when the region has no fill.
    if (item.kind === 'region' && this.hitsRegionName(view, item, pos)) return true;
    if (item.kind === 'label') {
      const at = this.scr(view, item);
      if (!at) return false;
      const k = this.screenScale(view, item);
      const s = this.host.compositeWidth() / REFERENCE_WIDTH;
      const box = measureLabel(this.measureCtx, item, s);
      // Undo rotation around the anchor.
      const a = (-item.rotation * Math.PI) / 180;
      const dx = pos.x - at.x;
      const dy = pos.y - at.y;
      const rx = dx * Math.cos(a) - dy * Math.sin(a);
      const ry = dx * Math.sin(a) + dy * Math.cos(a);
      const pad = 4;
      return rx >= box.left * k - pad && rx <= box.right * k + pad && Math.abs(ry) <= (box.h * k) / 2 + pad;
    }
    const closed = item.kind === 'region';
    const samples = samplePath(item.points, item.smooth, closed);
    const scr = this.screenPath(view, samples, item.points[0].u);
    const tol = item.kind === 'route' ? Math.max(6, item.width) : Math.max(5, item.strokeWidth);
    for (let i = 1; i < scr.length; i++) {
      const a = scr[i - 1];
      const b = scr[i];
      if (a && b && distToSegment(pos, a, b) <= tol) return true;
    }
    if (item.kind === 'region' && uv && item.fillOpacity > 0) {
      for (const k of [-1, 0, 1]) if (pointInPolygon({ u: uv.u + k, v: uv.v }, samples)) return true;
    }
    return false;
  }

  // -------------------------------------------------------- pointer events

  /** True while the last pointer used was a finger or pen (sizes handles for touch). */
  coarse = false;
  /** Pointers currently down: a second finger means a pinch, not an edit. */
  private pointers = new Set<number>();
  private longPress = 0;

  private onDown(view: MapView, pos: XY, e: PointerEvent): void {
    if (e.button !== 0) return;
    const coarse = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (coarse !== this.coarse) {
      this.coarse = coarse;
      this.host.redrawOverlay();
    }
    this.pointers.add(e.pointerId);
    if (this.pointers.size > 1) {
      // Pinch / two-finger pan: forget the first finger's tap or drag.
      clearTimeout(this.longPress);
      this.down = null;
      if (this.drag) this.endDrag(view);
      return;
    }
    this.down = { x: pos.x, y: pos.y, view, id: e.pointerId };
    if (this.tool !== 'select') return;
    const uv = view.screenToUV(pos.x, pos.y);
    const handle = this.hitHandle(view, pos);
    const item = this.selected;
    if (handle && item) {
      if (e.altKey && handle.kind === 'vertex') {
        this.removeVertex(item.id, handle.index);
        this.down = null;
        view.setNavigationEnabled(false);
        return;
      }
      this.startDrag(view, e, { kind: handle.kind, itemId: item.id, index: handle.index, startUV: uv ?? { u: 0, v: 0 } });
      if (coarse && handle.kind === 'vertex') {
        clearTimeout(this.longPress);
        this.longPress = window.setTimeout(() => {
          const d = this.drag;
          if (!d || d.moved || d.itemId !== item.id) return;
          this.drag = null;
          this.down = null;
          view.setNavigationEnabled(true);
          this.removeVertex(item.id, handle.index);
          navigator.vibrate?.(30);
        }, LONG_PRESS_MS);
      }
      return;
    }
    // The selected region's name is dragged on its own (it may hide regions inside a continent).
    if (item?.kind === 'region' && uv && this.eachCopy(view, () => this.hitsRegionName(view, item, pos))) {
      this.startDrag(view, e, { kind: 'name', itemId: item.id, index: 0, startUV: uv });
      return;
    }
    if (item && uv && this.eachCopy(view, () => this.hitsItem(view, item, pos, uv))) {
      this.startDrag(view, e, { kind: item.kind === 'label' ? 'label' : 'move', itemId: item.id, index: 0, startUV: uv });
    }
  }

  private startDrag(view: MapView, e: PointerEvent, d: Pick<Drag, 'kind' | 'itemId' | 'index' | 'startUV'>): void {
    const item = findItem(this.project, d.itemId)?.item;
    if (!item) return;
    const original =
      item.kind === 'label' ? [{ u: item.u, v: item.v }] : d.kind === 'name' && item.kind === 'region' ? [regionLabelAt(item)] : item.points.map((p) => ({ ...p }));
    this.drag = { ...d, original, inserted: false, moved: false };
    view.setNavigationEnabled(false);
    try {
      view.element.setPointerCapture(e.pointerId);
    } catch {
      /* not all elements support capture (e.g. synthetic events) */
    }
  }

  private onMove(view: MapView, pos: XY, _e: PointerEvent): void {
    const uv = view.screenToUV(pos.x, pos.y);
    this.hover = { view, uv, x: pos.x, y: pos.y };
    this.host.cursorMoved(uv);
    const d = this.drag;
    if (d && uv) {
      const found = findItem(this.project, d.itemId);
      if (!found) return;
      const item = found.item;
      // A finger trembles: only start moving after a few pixels (keeps long-press possible).
      if (!d.moved && this.coarse && this.down && Math.hypot(pos.x - this.down.x, pos.y - this.down.y) < TOUCH_CLICK_SLOP) return;
      d.moved = true;
      if (item.kind === 'label') {
        const p = unwrapNear(d.original[0], uv);
        const start = unwrapNear(d.original[0], d.startUV);
        const target = d.kind === 'label' ? { u: d.original[0].u + p.u - start.u, v: d.original[0].v + p.v - start.v } : p;
        item.u = wrapU(target.u);
        item.v = clampV(target.v);
      } else if (d.kind === 'name') {
        if (item.kind !== 'region') return;
        const p = unwrapNear(d.startUV, uv);
        const c = polygonCentroid(item.points);
        const at = { u: d.original[0].u + p.u - d.startUV.u, v: clampV(d.original[0].v + p.v - d.startUV.v) };
        item.labelOffset = { u: at.u - c.u, v: at.v - c.v };
      } else if (d.kind === 'move') {
        const start = d.startUV;
        const p = unwrapNear(start, uv);
        const du = p.u - start.u;
        const dv = p.v - start.v;
        item.points = d.original.map((o) => ({ u: o.u + du, v: clampV(o.v + dv) }));
        this.normalisePoints(item.points);
      } else {
        if (d.kind === 'mid' && !d.inserted) {
          const a = item.points[d.index];
          item.points.splice(d.index + 1, 0, { ...a });
          d.index += 1;
          d.inserted = true;
          d.kind = 'vertex';
          d.original = item.points.map((p) => ({ ...p }));
        }
        // Follow the pointer continuously from where the vertex is now.
        const p = unwrapNear(item.points[d.index], uv);
        item.points[d.index] = { u: p.u, v: clampV(p.v) };
        this.normalisePoints(item.points);
      }
      this.host.changed();
      return;
    }
    if (this.drawing.length || this.measure.length) this.host.redrawOverlay();
  }

  /** Keeps the first point of a path inside [0,1) while preserving relative positions. */
  private normalisePoints(points: UV[]): void {
    const shift = Math.floor(points[0].u);
    if (shift !== 0) for (const p of points) p.u -= shift;
  }

  private endDrag(view: MapView): void {
    clearTimeout(this.longPress);
    view.setNavigationEnabled(true);
    const d = this.drag;
    this.drag = null;
    if (d?.moved) this.host.commit();
  }

  private onUp(view: MapView, pos: XY, e: PointerEvent): void {
    const multi = this.pointers.size > 1;
    this.pointers.delete(e.pointerId);
    clearTimeout(this.longPress);
    if (multi) {
      this.down = null;
      return;
    }
    const down = this.down;
    this.down = null;
    if (this.drag) {
      this.endDrag(view);
      return;
    }
    view.setNavigationEnabled(true);
    if (!down || down.view !== view || e.button !== 0) return;
    if (Math.hypot(pos.x - down.x, pos.y - down.y) > (this.coarse ? TOUCH_CLICK_SLOP : CLICK_SLOP)) return;
    const uv = view.screenToUV(pos.x, pos.y);
    this.click(view, pos, uv);
  }

  /** A click (no drag) at a screen position. Public for tests. */
  click(view: MapView, pos: XY, uv: UV | null): void {
    switch (this.tool) {
      case 'select': {
        this.select(this.hitItem(view, pos, uv)?.id ?? null);
        break;
      }
      case 'label':
        if (uv) this.addLabelAt(uv);
        break;
      case 'route':
      case 'region': {
        if (!uv) return;
        const n = this.drawing.length;
        if (n >= (this.tool === 'route' ? 2 : 3)) {
          const near = (p: XY | null) => !!p && Math.hypot(p.x - pos.x, p.y - pos.y) <= (this.coarse ? TOUCH_HIT_R : HANDLE_R + 2);
          const closes = this.eachCopy(view, () => {
            const last = this.scr(view, this.drawing[n - 1], this.drawing[0].u);
            const first = this.scr(view, this.drawing[0], this.drawing[0].u);
            return near(last) || (this.tool === 'region' && near(first));
          });
          if (closes) {
            this.finishDrawing();
            return;
          }
        }
        this.addPoint(uv, view);
        break;
      }
      case 'wand':
        if (uv) this.wandAt(uv);
        break;
      case 'measure':
        if (uv) this.addPoint(uv, view);
        break;
    }
  }

  // --------------------------------------------------------------- overlay

  drawOverlay(ctx: CanvasRenderingContext2D, view: MapView): void {
    const item = this.selected;
    const saved = this.copy;
    for (const c of view.copies()) {
      this.copy = c;
      if (item) this.drawSelection(ctx, view, item);
      if (this.drawing.length) this.drawInProgress(ctx, view, this.drawing, this.tool === 'region', '#00e0ff');
      if (this.measure.length) this.drawInProgress(ctx, view, this.measure, false, '#ffd400');
    }
    this.copy = saved;
  }

  private strokeScreen(ctx: CanvasRenderingContext2D, scr: Array<XY | null>): void {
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

  private drawSelection(ctx: CanvasRenderingContext2D, view: MapView, item: Item): void {
    ctx.save();
    ctx.strokeStyle = '#00e0ff';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    if (item.kind === 'label') {
      const at = this.scr(view, item);
      if (at) {
        const k = this.screenScale(view, item);
        const box = measureLabel(this.measureCtx, item, this.host.compositeWidth() / REFERENCE_WIDTH);
        ctx.save();
        ctx.translate(at.x, at.y);
        ctx.rotate((item.rotation * Math.PI) / 180);
        ctx.strokeRect(box.left * k - 4, (-box.h * k) / 2 - 3, (box.right - box.left) * k + 8, box.h * k + 6);
        ctx.restore();
      }
    } else {
      const samples = samplePath(item.points, item.smooth, item.kind === 'region');
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.5;
      this.strokeScreen(ctx, this.screenPath(view, item.points.concat(item.kind === 'region' ? [item.points[0]] : []), item.points[0].u));
      ctx.globalAlpha = 1;
      ctx.setLineDash([5, 4]);
      this.strokeScreen(ctx, this.screenPath(view, samples, item.points[0].u));
      // The name can be dragged: a box like a label's shows it.
      const box = item.kind === 'region' ? this.regionNameBox(view, item) : null;
      if (box) ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    }
    ctx.setLineDash([]);
    // Many vertices (e.g. from the magic wand): smaller handles, to keep it readable. The
    // mid-points stay: dragging one is how a new point is added.
    const dense = item.kind !== 'label' && item.points.length > 40;
    for (const h of this.handlesFor(view, item)) {
      // Labels are dragged by their whole box: a dot on the anchor would hide the symbol or text.
      if (h.kind === 'label') continue;
      ctx.beginPath();
      if (dense) {
        const mid = h.kind === 'mid';
        ctx.arc(h.at.x, h.at.y, mid ? 2.5 : 3, 0, Math.PI * 2);
        ctx.fillStyle = mid ? 'rgba(0,224,255,0.6)' : '#ffffff';
        ctx.fill();
        ctx.strokeStyle = mid ? '#00e0ff' : '#0077aa';
        ctx.lineWidth = 1;
        ctx.stroke();
        continue;
      }
      const R = this.coarse ? TOUCH_HANDLE_R : HANDLE_R;
      if (h.kind === 'mid') {
        ctx.arc(h.at.x, h.at.y, R - 2.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,224,255,0.35)';
        ctx.fill();
        ctx.strokeStyle = '#00e0ff';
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

  private drawInProgress(ctx: CanvasRenderingContext2D, view: MapView, pts: UV[], closed: boolean, color: string): void {
    const ref = pts[0].u;
    const all = pts.slice();
    const h = this.hover && this.hover.view === view ? this.hover.uv : null;
    const hov = !h ? null : view.kind === 'flat' ? { u: this.flatU(view, pts[pts.length - 1], h), v: h.v } : unwrapNear(pts[pts.length - 1], h);
    if (hov) all.push(hov);
    if (closed && all.length >= 3) all.push(pts[0]);
    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    this.strokeScreen(ctx, this.screenPath(view, all, ref));
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.setLineDash([6, 4]);
    this.strokeScreen(ctx, this.screenPath(view, all, ref));
    ctx.setLineDash([]);
    for (const p of pts) {
      const s = this.scr(view, p, ref);
      if (!s) continue;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Live distance next to the cursor.
    const R = this.project.settings.radiusKm;
    const unit = resolveUnit(this.project.settings);
    const measurePts = hov ? [...pts, hov] : pts;
    if (this.copy === 0 && measurePts.length >= 2 && this.hover && this.hover.view === view) {
      let text = formatDistance(pathLength(measurePts, false, R), unit);
      if (closed && measurePts.length >= 3) text = formatArea(polygonArea(measurePts, R), unit);
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000';
      ctx.fillStyle = color;
      ctx.strokeText(text, this.hover.x + 14, this.hover.y - 10);
      ctx.fillText(text, this.hover.x + 14, this.hover.y - 10);
    }
    ctx.restore();
  }
}

