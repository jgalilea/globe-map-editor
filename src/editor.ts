import { t } from './i18n';
import type { UV, XY } from './geo';
import { clampV, densify, distToSegment, pathLength, pointInPolygon, polygonArea, polygonCentroid, samplePath, unwrapNear, uvDistance, wrapU } from './geo';
import type { Item, LabelPreset, Project, RegionItem } from './model';
import { addItem, cloneItems, findItem, findLayer, newLabel, newRegion, newRoute, targetLayerFor } from './model';
import { REFERENCE_WIDTH, measureLabel, measureRegionLabel, regionLabelAt } from './render';
import { formatArea, formatDistance, resolveUnit } from './units';
import type { Bounds, MapView } from './views/types';
import type { Frame } from './render';
import { wandRegion, type Pixels, type WandOptions } from './wand';

/** `area`: choosing the part of the map to export (not in the toolbar; from the Export menu). */
export type Tool = 'select' | 'label' | 'route' | 'region' | 'wand' | 'measure' | 'area';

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
  /** A rectangle was dragged with the area tool (screen corners on the flat view). */
  areaChosen(box: { x0: number; y0: number; x1: number; y1: number }): void;
  /** The title or legend box under a screen position, with its place (fractions of `frame`). */
  decorationAt(view: MapView, pos: XY): { id: 'title' | 'legend'; frame: Frame; x: number; y: number } | null;
  /** Moves the title or legend (live; `commit` follows when the drag ends). */
  moveDecoration(id: 'title' | 'legend', x: number, y: number): void;
  /** The title or legend was clicked without moving it: show its settings. */
  decorationClicked(id: 'title' | 'legend'): void;
}

type Handle = { kind: 'vertex' | 'mid' | 'label'; index: number; at: XY };

interface Drag {
  /**
   * `name`: a region's name, moved on its own (`original` holds where it was). `group`: several
   * selected items moved together (`group` holds where each was). `box`: a selection rectangle.
   */
  kind: 'vertex' | 'mid' | 'label' | 'move' | 'name' | 'group' | 'box' | 'deco';
  itemId: string;
  index: number;
  startUV: UV;
  original: UV[];
  inserted: boolean;
  moved: boolean;
  group?: Array<{ id: string; original: UV[] }>;
  /** Screen corners of the selection rectangle. */
  box?: { x0: number; y0: number; x1: number; y1: number };
  /** The title or legend being dragged: where it was and where the pointer started. */
  deco?: { id: 'title' | 'legend'; frame: Frame; x: number; y: number; px: number; py: number };
}

/**
 * A point of another route or region that a new or dragged point sticks to: vertex `index`
 * (t = 0) or the edge from `index` to the next vertex, `t` of the way along.
 */
export interface Snap {
  id: string;
  index: number;
  t: number;
  at: UV;
  /** Where it is on screen (for the marker). */
  screen: XY;
}

/** What Ctrl+C keeps: plain copies of the items and the layer each came from. */
export interface Clipboard {
  items: Item[];
  layers: string[];
  /** How many times it was pasted without a pointer on the map (each paste moves a bit more). */
  pasted: number;
}

/** Duplicates and pastes without a place to go are moved this much (map units) from the original. */
const COPY_OFFSET = 0.015;

const HANDLE_R = 7;
const CLICK_SLOP = 5;
/** Touch: bigger handles and more room for a finger that moves a little while tapping. */
const TOUCH_HANDLE_R = 11;
const TOUCH_HIT_R = 22;
const TOUCH_CLICK_SLOP = 12;
/** Touch and hold a vertex this long to delete it (the touch version of Alt+click). */
const LONG_PRESS_MS = 600;
/** How close (screen pixels) a point must be to another item's vertex or edge to stick to it. */
const SNAP_R = 9;
const TOUCH_SNAP_R = 16;

export class Editor {
  tool: Tool = 'select';
  /** The selected item whose properties and points are shown. */
  selectedId: string | null = null;
  /** Other selected items (Shift+click, selection rectangle). */
  private extraIds: string[] = [];
  /** On touch, taps add to the selection instead of replacing it (there is no Shift). */
  additive = false;
  clipboard: Clipboard | null = null;
  drawing: UV[] = [];
  /**
   * For each point of `drawing`: what it stuck to, or 'traced' for the points added along a
   * border between two stuck points (taken back together with the point after them).
   */
  private drawSnaps: Array<Snap | null | 'traced'> = [];
  measure: UV[] = [];
  /** Magnet: new and dragged points stick to the vertices and edges of other routes and regions. */
  snapEnabled = true;
  /** The point the pointer would stick to now, shown with a ring. */
  private snapHint: { view: MapView; snap: Snap } | null = null;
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
      this.snapHint = null;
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
    this.snapHint = null;
    if (tool !== 'measure') this.measure = [];
    this.host.measureChanged();
    this.host.toolChanged();
    this.host.redrawOverlay();
  }

  select(id: string | null): void {
    this.selectedId = id;
    this.extraIds = [];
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

  /** Every selected item that still exists, the main one first. */
  get selectedIds(): string[] {
    const ids = this.selectedId ? [this.selectedId, ...this.extraIds] : [];
    return ids.filter((id, i) => ids.indexOf(id) === i && findItem(this.project, id));
  }

  get selectedItems(): Item[] {
    return this.selectedIds.map((id) => findItem(this.project, id)!.item);
  }

  /** Selects several items; the first is the main one. */
  selectMany(ids: string[]): void {
    const [first, ...rest] = ids;
    this.select(first ?? null);
    this.extraIds = rest;
    this.host.selectionChanged();
    this.host.redrawOverlay();
  }

  /** Adds an item to the selection, or takes it out if it was in. */
  toggleSelect(id: string): void {
    const ids = this.selectedIds;
    this.selectMany(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
  }

  /** Everything that can be picked on the map: visible, unlocked layers. */
  selectAll(): void {
    this.selectMany(this.project.layers.filter((l) => l.visible && !l.locked).flatMap((l) => l.items.map((i) => i.id)));
  }

  /** True when the item's layer is locked: it isn't moved or edited on the map. */
  isLocked(id: string): boolean {
    return !!findItem(this.project, id)?.layer.locked;
  }

  // ------------------------------------------------------ copy and paste

  /** Keeps a copy of the selection for `paste`. Returns how many items were copied. */
  copySelection(): number {
    const found = this.selectedIds.map((id) => findItem(this.project, id)!);
    if (!found.length) return 0;
    this.clipboard = { items: found.map((f) => structuredClone(f.item)), layers: found.map((f) => f.layer.id), pasted: 0 };
    return found.length;
  }

  /** Copies the selection and deletes it. */
  cutSelection(): number {
    const n = this.copySelection();
    if (n) this.deleteSelected();
    return n;
  }

  /**
   * Adds copies of the clipboard. With the pointer on the map they go there (the group keeps
   * its shape); otherwise a little down and to the right of the originals.
   */
  paste(clip: Clipboard | null = this.clipboard): number {
    if (!clip?.items.length) return 0;
    const at = this.hover?.uv ?? null;
    let du: number;
    let dv: number;
    if (at) {
      const c = groupCentre(clip.items);
      const p = unwrapNear(c, at);
      du = p.u - c.u;
      dv = p.v - c.v;
    } else {
      clip.pasted++;
      du = dv = COPY_OFFSET * clip.pasted;
    }
    return this.addCopies(clip.items, clip.layers, du, dv);
  }

  /** Copies of the selected items, next to them, in the same layers. */
  duplicateSelection(): number {
    const found = this.selectedIds.map((id) => findItem(this.project, id)!);
    return this.addCopies(found.map((f) => f.item), found.map((f) => f.layer.id), COPY_OFFSET, COPY_OFFSET);
  }

  private addCopies(items: Item[], layers: string[], du: number, dv: number): number {
    const copies = cloneItems(structuredClone(items), du, dv);
    if (!copies.length) return 0;
    copies.forEach((item, i) => {
      // Same layer as the original when it is still there and not locked; else the active one.
      const original = findLayer(this.project, layers[i] ?? '');
      const layer = original && !original.locked ? original : targetLayerFor(this.project, item.kind, this.host.activeLayerId);
      layer.items.push(item);
    });
    this.host.commit();
    this.selectMany(copies.map((c) => c.id));
    return copies.length;
  }

  private nudgeTimer = 0;

  /**
   * Arrow keys: moves the selected (unlocked) items by a few screen pixels of `view`, so the
   * step stays small when zoomed in. Repeated presses make a single undo step.
   */
  nudge(view: MapView, dx: number, dy: number): boolean {
    const items = this.selectedIds.filter((id) => !this.isLocked(id)).map((id) => findItem(this.project, id)!.item);
    if (!items.length) return false;
    const first = items[0];
    const at = first.kind === 'label' ? first : first.points[0];
    // Screen pixels per map pixel there (the map is W × W/2 pixels); 1 when off screen.
    const k = this.eachCopy(view, () => this.screenScale(view, at)) || 1;
    const W = this.host.compositeWidth();
    const du = dx / k / W;
    const dv = dy / k / (W / 2);
    for (const it of items) moveItem(it, du, dv);
    this.host.changed();
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = window.setTimeout(() => this.host.commit(), 400);
    return true;
  }

  /** Esc: cancel drawing, then clear measure, then deselect. */
  escape(): void {
    if (this.drawing.length) this.drawing = [];
    else if (this.measure.length) {
      this.measure = [];
      this.host.measureChanged();
    } else if (this.selectedId) {
      this.additive = false;
      this.select(null);
    } else this.setTool('select');
    this.host.redrawOverlay();
  }

  /** Points of the route/region being drawn (for the on-screen Finish/Cancel buttons). */
  get drawingCount(): number {
    return this.drawing.length;
  }

  /** Removes the last point of the path being drawn (or of the measurement). */
  undoPoint(): void {
    if (this.drawing.length) {
      // A point that traced a border takes the traced points with it.
      do {
        this.drawing.pop();
        this.drawSnaps.pop();
      } while (this.drawSnaps[this.drawSnaps.length - 1] === 'traced');
    } else if (this.measure.length) {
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
  addPoint(uv: UV, view?: MapView, snap: Snap | null = null): void {
    const p = { u: uv.u, v: clampV(uv.v) };
    const measuring = this.tool === 'measure';
    const list = measuring ? this.measure : this.drawing;
    if (!list.length) {
      this.drawShift = Math.floor(p.u);
      list.push({ u: p.u - this.drawShift, v: p.v });
      if (!measuring) this.drawSnaps = [snap];
    } else {
      if (!measuring) {
        // Two points in a row on the same border: follow it between them.
        const prev = this.drawSnaps[this.drawSnaps.length - 1];
        if (snap && prev && prev !== 'traced' && prev.id === snap.id) {
          for (const q of this.traceBetween(prev, snap)) {
            list.push(unwrapNear(list[list.length - 1], q));
            this.drawSnaps.push('traced');
          }
        }
      }
      // A point stuck to something goes exactly there; else, on the flat map, where it is seen.
      if (view?.kind === 'flat' && !snap) list.push({ u: this.flatU(view, list[list.length - 1], p), v: p.v });
      else list.push(unwrapNear(list[list.length - 1], p));
      if (!measuring) this.drawSnaps.push(snap);
    }
    if (measuring) this.host.measureChanged();
    this.host.redrawOverlay();
  }

  /**
   * The vertices of a route or region strictly between two points stuck to it, the shorter
   * way round for a region.
   */
  traceBetween(a: Snap, b: Snap): UV[] {
    const item = findItem(this.project, a.id)?.item;
    if (!item || item.kind === 'label' || a.id !== b.id) return [];
    const pts = item.points;
    const n = pts.length;
    const pa = a.index + a.t;
    const pb = b.index + b.t;
    if (Math.abs(pa - pb) < 1e-9) return [];
    const walk = (dir: 1 | -1): number[] => {
      const out: number[] = [];
      if (item.kind === 'route') {
        if ((pb - pa) * dir < 0) return [];
        for (let k = dir > 0 ? Math.floor(pa) + 1 : Math.ceil(pa) - 1; dir > 0 ? k < pb : k > pb; k += dir) out.push(k);
        return out;
      }
      const end = dir > 0 ? (pb > pa ? pb : pb + n) : pb < pa ? pb : pb - n;
      for (let k = dir > 0 ? Math.floor(pa) + 1 : Math.ceil(pa) - 1; dir > 0 ? k < end : k > end; k += dir) out.push(((k % n) + n) % n);
      return out;
    };
    const length = (idx: number[]) => {
      const path = [a.at, ...idx.map((k) => pts[k]), b.at];
      let sum = 0;
      for (let i = 1; i < path.length; i++) sum += Math.hypot(unwrapNear(path[i - 1], path[i]).u - path[i - 1].u, path[i].v - path[i - 1].v);
      return sum;
    };
    const fwd = walk(1);
    const bwd = walk(-1);
    const best = item.kind === 'route' ? (fwd.length ? fwd : bwd) : length(fwd) <= length(bwd) ? fwd : bwd;
    return best.map((k) => ({ ...pts[k] }));
  }

  /**
   * The nearest vertex (or, failing that, edge) of a visible route or region within reach of
   * a screen position. Locked layers count: they are what one usually draws against.
   */
  findSnap(view: MapView, pos: XY, excludeId: string | null = null): Snap | null {
    if (!this.snapEnabled) return null;
    const R = this.coarse ? TOUCH_SNAP_R : SNAP_R;
    let vertex: Snap | null = null;
    let vd = R;
    let edge: Snap | null = null;
    let ed = R * 0.8;
    // Only items whose box is within reach of the pointer are looked at closely (projecting
    // every point on every move was slow on the globe with large wand regions).
    const here = view.screenToUV(pos.x, pos.y);
    if (!here) return null;
    const k = this.screenScale(view, here) || 1;
    const W = this.host.compositeWidth();
    const reachV = (2 * R) / k / (W / 2);
    const reachU = (2 * R) / k / W / Math.max(0.05, Math.cos((here.v - 0.5) * Math.PI));
    const near = (pts: UV[]) => {
      let u0 = Infinity;
      let u1 = -Infinity;
      let v0 = Infinity;
      let v1 = -Infinity;
      const ref = pts[0];
      for (const p of pts) {
        const u = unwrapNear(ref, p).u;
        if (u < u0) u0 = u;
        if (u > u1) u1 = u;
        if (p.v < v0) v0 = p.v;
        if (p.v > v1) v1 = p.v;
      }
      if (here.v < v0 - reachV || here.v > v1 + reachV) return false;
      const hu = unwrapNear({ u: (u0 + u1) / 2, v: here.v }, here).u;
      return u1 - u0 > 0.9 || (hu >= u0 - reachU && hu <= u1 + reachU);
    };
    const saved = this.copy;
    // On the globe a straight edge on the map is curved on screen: test it in short pieces.
    const pieces = (a: UV, b: UV) => (view.kind === 'globe' ? Math.max(1, Math.ceil(Math.hypot(b.u - a.u, b.v - a.v) / 0.01)) : 1);
    try {
      for (const layer of this.project.layers) {
        if (!layer.visible || layer.type === 'labels') continue;
        for (const item of layer.items) {
          if (item.kind === 'label' || item.id === excludeId || !near(item.points)) continue;
          const pts = item.points;
          const n = pts.length;
          const ref = pts[0].u;
          const segs = item.kind === 'region' ? n : n - 1;
          for (const c of view.copies()) {
            this.copy = c;
            const scr = pts.map((p) => this.scr(view, p, ref));
            for (let i = 0; i < n; i++) {
              const s = scr[i];
              if (!s) continue;
              const d = Math.hypot(s.x - pos.x, s.y - pos.y);
              if (d < vd) {
                vd = d;
                vertex = { id: item.id, index: i, t: 0, at: { ...pts[i] }, screen: s };
              }
            }
            if (vertex) continue;
            for (let i = 0; i < segs; i++) {
              const a = pts[i];
              const b = unwrapNear(a, pts[(i + 1) % n]);
              const m = pieces(a, b);
              let prev = m === 1 ? scr[i] : this.scr(view, a, ref);
              for (let j = 0; j < m; j++) {
                const t1 = (j + 1) / m;
                const next = m === 1 ? this.scr(view, pts[(i + 1) % n], ref) : this.scr(view, { u: a.u + (b.u - a.u) * t1, v: a.v + (b.v - a.v) * t1 }, ref);
                if (prev && next) {
                  const dx = next.x - prev.x;
                  const dy = next.y - prev.y;
                  const len2 = dx * dx + dy * dy;
                  const tt = len2 ? Math.max(0, Math.min(1, ((pos.x - prev.x) * dx + (pos.y - prev.y) * dy) / len2)) : 0;
                  const x = prev.x + dx * tt;
                  const y = prev.y + dy * tt;
                  const d = Math.hypot(x - pos.x, y - pos.y);
                  const t = (j + tt) / m;
                  if (d < ed && t > 1e-6 && t < 1 - 1e-6) {
                    ed = d;
                    edge = { id: item.id, index: i, t, at: { u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t }, screen: { x, y } };
                  }
                }
                prev = next;
              }
            }
          }
        }
      }
    } finally {
      this.copy = saved;
    }
    return vertex ?? edge;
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
    const kind = this.tool === 'route' ? 'route' : this.tool === 'region' ? 'region' : null;
    // A region that starts and ends on the same border is closed along it.
    const first = this.drawSnaps[0];
    const last = this.drawSnaps[this.drawSnaps.length - 1];
    if (kind === 'region' && pts.length >= 3 && first && last && first !== 'traced' && last !== 'traced' && first.id === last.id) {
      for (const q of this.traceBetween(last, first)) pts.push(unwrapNear(pts[pts.length - 1], q));
    }
    this.drawing = [];
    this.drawSnaps = [];
    this.snapHint = null;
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
    const ids = this.selectedIds;
    if (!ids.length) return false;
    for (const id of ids) {
      const found = findItem(this.project, id)!;
      found.layer.items.splice(found.index, 1);
    }
    this.selectedId = null;
    this.extraIds = [];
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

  /** The one selected item whose points can be dragged: not with several selected, nor locked. */
  private get editable(): Item | null {
    const item = this.selected;
    return item && this.extraIds.length === 0 && !this.isLocked(item.id) ? item : null;
  }

  private hitHandle(view: MapView, pos: XY): Handle | null {
    const item = this.editable;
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
      if (!layer.visible || layer.locked) continue;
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
      return rx >= box.left * k - pad && rx <= box.right * k + pad && Math.abs(ry - box.cy * k) <= (box.h * k) / 2 + pad;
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
    if (this.tool === 'area' && view.kind === 'flat') {
      this.drag = { kind: 'box', itemId: '', index: 0, startUV: { u: 0, v: 0 }, original: [], inserted: false, moved: false, box: { x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y } };
      view.setNavigationEnabled(false);
      try {
        view.element.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic events */
      }
      return;
    }
    if (this.tool !== 'select') return;
    // The title and the legend are drawn over everything: they are picked first.
    const deco = e.shiftKey ? null : this.host.decorationAt(view, pos);
    if (deco) {
      this.drag = { kind: 'deco', itemId: '', index: 0, startUV: { u: 0, v: 0 }, original: [], inserted: false, moved: false, deco: { ...deco, px: pos.x, py: pos.y } };
      view.setNavigationEnabled(false);
      try {
        view.element.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic events */
      }
      return;
    }
    const uv = view.screenToUV(pos.x, pos.y);
    const handle = this.hitHandle(view, pos);
    const item = this.editable;
    // Several selected: dragging any of them moves them all.
    const ids = this.selectedIds;
    if (ids.length > 1 && uv && !e.shiftKey) {
      const hit = ids.find((id) => {
        const it = findItem(this.project, id)!;
        return !it.layer.locked && this.eachCopy(view, () => this.hitsItem(view, it.item, pos, uv));
      });
      if (hit) {
        this.startDrag(view, e, { kind: 'group', itemId: hit, index: 0, startUV: uv });
        return;
      }
    }
    // Shift (or the touch "add" mode) on an empty spot: a selection rectangle.
    if ((e.shiftKey || this.additive) && !this.hitItem(view, pos, uv)) {
      this.drag = { kind: 'box', itemId: '', index: 0, startUV: uv ?? { u: 0, v: 0 }, original: [], inserted: false, moved: false, box: { x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y } };
      view.setNavigationEnabled(false);
      try {
        view.element.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic events */
      }
      return;
    }
    if (e.shiftKey) return;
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
    const group =
      d.kind === 'group'
        ? this.selectedIds
            .filter((id) => !this.isLocked(id))
            .map((id) => {
              const it = findItem(this.project, id)!.item;
              return { id, original: it.kind === 'label' ? [{ u: it.u, v: it.v }] : it.points.map((p) => ({ ...p })) };
            })
        : undefined;
    const original =
      item.kind === 'label' ? [{ u: item.u, v: item.v }] : d.kind === 'name' && item.kind === 'region' ? [regionLabelAt(item)] : item.points.map((p) => ({ ...p }));
    this.drag = { ...d, original, inserted: false, moved: false, group };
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
    if (d?.deco) {
      const g = d.deco;
      if (!d.moved && Math.hypot(pos.x - g.px, pos.y - g.py) < (this.coarse ? TOUCH_CLICK_SLOP : CLICK_SLOP)) return;
      d.moved = true;
      const clamp = (x: number) => Math.min(1, Math.max(0, x));
      this.host.moveDecoration(g.id, clamp(g.x + (pos.x - g.px) / g.frame.w), clamp(g.y + (pos.y - g.py) / g.frame.h));
      return;
    }
    if (d?.box) {
      d.box.x1 = pos.x;
      d.box.y1 = pos.y;
      d.moved = true;
      this.host.redrawOverlay();
      return;
    }
    if (d?.group && uv) {
      if (!d.moved && this.coarse && this.down && Math.hypot(pos.x - this.down.x, pos.y - this.down.y) < TOUCH_CLICK_SLOP) return;
      d.moved = true;
      const p = unwrapNear(d.startUV, uv);
      const du = p.u - d.startUV.u;
      const dv = p.v - d.startUV.v;
      for (const g of d.group) {
        const it = findItem(this.project, g.id)?.item;
        if (!it) continue;
        if (it.kind === 'label') [it.u, it.v] = [g.original[0].u, g.original[0].v];
        else it.points = g.original.map((o) => ({ ...o }));
        moveItem(it, du, dv);
      }
      this.host.changed();
      return;
    }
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
        // Follow the pointer continuously from where the vertex is now; the magnet may hold it
        // on another item's vertex or edge (Alt lets go).
        const snap = _e.altKey ? null : this.findSnap(view, pos, item.id);
        this.snapHint = snap ? { view, snap } : null;
        const p = unwrapNear(item.points[d.index], snap ? snap.at : uv);
        item.points[d.index] = { u: p.u, v: clampV(p.v) };
        this.normalisePoints(item.points);
      }
      this.host.changed();
      return;
    }
    if (this.tool === 'route' || this.tool === 'region') {
      const snap = _e.altKey ? null : this.findSnap(view, pos);
      const had = this.snapHint;
      this.snapHint = snap ? { view, snap } : null;
      if (had || snap) this.host.redrawOverlay();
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
    this.snapHint = null;
    view.setNavigationEnabled(true);
    const d = this.drag;
    this.drag = null;
    if (d?.deco) {
      if (d.moved) this.host.commit();
      else this.host.decorationClicked(d.deco.id);
      return;
    }
    if (d?.box) {
      if (d.moved && this.tool === 'area') this.host.areaChosen(d.box);
      else if (d.moved) this.selectInBox(view, d.box);
      this.host.redrawOverlay();
      return;
    }
    if (d?.moved) this.host.commit();
  }

  /** Adds to the selection every pickable item with a point (or a label) inside the rectangle. */
  private selectInBox(view: MapView, b: { x0: number; y0: number; x1: number; y1: number }): void {
    const x0 = Math.min(b.x0, b.x1);
    const x1 = Math.max(b.x0, b.x1);
    const y0 = Math.min(b.y0, b.y1);
    const y1 = Math.max(b.y0, b.y1);
    const inside = (p: XY | null) => !!p && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    const hits: string[] = [];
    for (const layer of this.project.layers) {
      if (!layer.visible || layer.locked) continue;
      for (const item of layer.items) {
        const pts = item.kind === 'label' ? [{ u: item.u, v: item.v }] : densify(item.points, 0.01);
        const ref = item.kind === 'label' ? undefined : item.points[0].u;
        if (this.eachCopy(view, () => pts.some((p) => inside(this.scr(view, p, ref))))) hits.push(item.id);
      }
    }
    const ids = this.selectedIds;
    this.selectMany([...ids, ...hits.filter((id) => !ids.includes(id))]);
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
    const boxTap = this.drag?.box && !this.drag.moved;
    if (this.drag) {
      this.endDrag(view);
      if (!boxTap) return;
    }
    view.setNavigationEnabled(true);
    if (!down || down.view !== view || e.button !== 0) return;
    if (Math.hypot(pos.x - down.x, pos.y - down.y) > (this.coarse ? TOUCH_CLICK_SLOP : CLICK_SLOP)) return;
    const uv = view.screenToUV(pos.x, pos.y);
    this.click(view, pos, uv, e.shiftKey, e.altKey);
  }

  /** A click (no drag) at a screen position. Shift adds to the selection. Public for tests. */
  click(view: MapView, pos: XY, uv: UV | null, shift = false, free = false): void {
    switch (this.tool) {
      case 'select': {
        const hit = this.hitItem(view, pos, uv)?.id ?? null;
        if (shift || this.additive) {
          if (hit) this.toggleSelect(hit);
        } else this.select(hit);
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
        // Alt: no magnet for this point.
        const snap = free ? null : this.findSnap(view, pos);
        this.addPoint(snap ? snap.at : uv, view, snap);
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
    const items = this.selectedItems;
    const handles = !!this.editable;
    const saved = this.copy;
    for (const c of view.copies()) {
      this.copy = c;
      for (const item of items) this.drawSelection(ctx, view, item, handles);
      if (this.drawing.length) this.drawInProgress(ctx, view, this.drawing, this.tool === 'region', '#00e0ff');
      if (this.measure.length) this.drawInProgress(ctx, view, this.measure, false, '#ffd400');
    }
    this.copy = saved;
    const area = this.project.settings.exportArea;
    if (this.tool === 'area' && area && view.kind === 'flat' && !this.drag?.box) this.drawArea(ctx, view, area);
    const hint = this.snapHint;
    if (hint && hint.view === view) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(hint.snap.screen.x, hint.snap.screen.y, hint.snap.t ? 6 : 8, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ff3df2';
      ctx.stroke();
      ctx.restore();
    }
    const b = this.drag?.box;
    if (b) {
      ctx.save();
      ctx.strokeStyle = '#00e0ff';
      ctx.fillStyle = 'rgba(0,224,255,0.12)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      const x = Math.min(b.x0, b.x1);
      const y = Math.min(b.y0, b.y1);
      ctx.fillRect(x, y, Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.strokeRect(x, y, Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.restore();
    }
  }

  /** The export area: everything else darkened, and a dashed frame. */
  private drawArea(ctx: CanvasRenderingContext2D, view: MapView, a: Bounds): void {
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
    ctx.strokeStyle = '#00e0ff';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    for (const r of rects) ctx.strokeRect(...r);
    ctx.restore();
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

  private drawSelection(ctx: CanvasRenderingContext2D, view: MapView, item: Item, handles: boolean): void {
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
        ctx.strokeRect(box.left * k - 4, box.cy * k - (box.h * k) / 2 - 3, (box.right - box.left) * k + 8, box.h * k + 6);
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
      const box = item.kind === 'region' && handles ? this.regionNameBox(view, item) : null;
      if (box) ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    }
    ctx.setLineDash([]);
    if (!handles) {
      ctx.restore();
      return;
    }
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
    const stuck = this.snapHint && this.snapHint.view === view && this.tool !== 'measure' ? this.snapHint.snap.at : null;
    const h = this.hover && this.hover.view === view ? stuck ?? this.hover.uv : null;
    const hov = !h ? null : view.kind === 'flat' && !stuck ? { u: this.flatU(view, pts[pts.length - 1], h), v: h.v } : unwrapNear(pts[pts.length - 1], h);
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

/** Moves an item by (du, dv) map units, keeping its first point's u in [0, 1). */
function moveItem(it: Item, du: number, dv: number): void {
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
function groupCentre(items: Item[]): UV {
  const b = itemsBounds(items)!;
  return { u: (b.u0 + b.u1) / 2, v: (b.v0 + b.v1) / 2 };
}
