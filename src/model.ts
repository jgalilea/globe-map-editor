import { t } from './i18n';
import type { UV } from './geo';
import type { MapArea } from './render';
import type { UnitId } from './units';
import { TRAVEL_MODES } from './units';

export type LayerType = 'labels' | 'routes' | 'regions';
export type Dash = 'solid' | 'dashed' | 'dotted';
/** Symbol next to a label: simple shapes, then map icons (see map-icons.ts). */
export const MARKERS = [
  'none',
  'dot',
  'star',
  'square',
  'castle',
  'tower',
  'temple',
  'shrine',
  'house',
  'sailboat',
  'ruins',
  'pyramid',
  'farm',
  'mine',
  'camp',
  'campfire',
  'stable',
  'battle',
  'shield',
  'magic',
  'potion',
  'dragon',
  'treasure',
  'crown',
  'danger',
  'city',
  'village',
  'skyscraper',
  'factory',
  'ship',
  'airport',
  'train',
  'car',
  'fuel',
  'hospital',
  'school',
  'bank',
  'stadium',
  'monument',
  'rocket',
  'planet',
  'ufo',
  'satellite',
  'alien',
  'robot',
  'atom',
  'radioactive',
  'radar',
  'antenna',
  'meteor',
  'galaxy',
  'forest',
  'tree',
  'mountain',
  'volcano',
  'waves',
  'lake',
  'desert',
  'snow',
  'fire',
  'wheat',
  'fish',
  'wildlife',
  'mushroom',
  'flag',
  'pin',
  'compass',
  'port',
  'lighthouse',
  'bridge',
  'store',
  'key',
  'door',
] as const;
export type Marker = (typeof MARKERS)[number];

export interface LabelItem {
  id: string;
  kind: 'label';
  u: number;
  v: number;
  text: string;
  /** Font size in pixels on a 2048 px wide map (scaled with the map). */
  size: number;
  color: string;
  halo: string;
  font: string;
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  /** Letter spacing in pixels on a 2048 px wide map. */
  spacing: number;
  rotation: number;
  /** Bend along an arc, -100…100: 100 is half a circle arching up, negative sags down. */
  curve: number;
  marker: Marker;
  /** Style the label was created with; its defaults are what "restore" goes back to. */
  preset: LabelPreset;
}

export interface RouteItem {
  id: string;
  kind: 'route';
  name: string;
  points: UV[];
  smooth: boolean;
  color: string;
  width: number;
  dash: Dash;
  arrow: boolean;
  showName: boolean;
  /** The name (and distance, duration) follows the route's line instead of a straight line. */
  nameAlong: boolean;
  showDistance: boolean;
  showDuration: boolean;
  mode: string;
  kmPerDay: number;
}

export interface RegionItem {
  id: string;
  kind: 'region';
  name: string;
  points: UV[];
  smooth: boolean;
  fill: string;
  /** 0 = fully transparent (only the border is drawn). */
  fillOpacity: number;
  stroke: string;
  strokeWidth: number;
  dash: Dash;
  showName: boolean;
  showArea: boolean;
  /** Font of the name and area, as for labels (CSS family list, may be a Google font). */
  font: string;
  labelSize: number;
  labelColor: string;
  /** Where the name goes, from the region's centre (it moves with the region). None: centred. */
  labelOffset?: UV;
}

export type Item = LabelItem | RouteItem | RegionItem;

/** What an item is or where it is, not how it looks: never copied by "copy style". */
const NOT_STYLE = new Set(['id', 'kind', 'u', 'v', 'text', 'name', 'points', 'labelOffset', 'preset']);

/** How an item looks (colours, sizes, font, symbol, line…), to give another item of its kind. */
export interface ItemStyle {
  kind: Item['kind'];
  props: Record<string, unknown>;
}

export function itemStyle(item: Item): ItemStyle {
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item)) if (!NOT_STYLE.has(k)) props[k] = v;
  return { kind: item.kind, props };
}

/** Gives an item a copied style. False (and nothing changes) for another kind of item. */
export function applyStyle(item: Item, style: ItemStyle): boolean {
  if (item.kind !== style.kind) return false;
  Object.assign(item, style.props);
  return true;
}

export interface Layer {
  id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  /** Its items can't be picked or moved on the map (still from the layer list). */
  locked: boolean;
  opacity: number;
  items: Item[];
}

export type ScalePosition = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';

export interface Settings {
  radiusKm: number;
  unit: UnitId;
  customUnitName: string;
  customUnitKm: number;
  showScale: boolean;
  /** White box behind the scale bar. */
  scaleBackground: boolean;
  scalePosition: ScalePosition;
  /** Size multiplier of the scale bar. */
  scaleSize: number;
  scaleColor: string;
  scaleSegments: number;
  /** "Escala en el ecuador" caption. */
  scaleNote: boolean;
  /** Meridians and parallels drawn over the map image. */
  grid: boolean;
  /** Degrees between grid lines. */
  gridStep: number;
  gridColor: string;
  gridOpacity: number;
  /** Degrees written along the equator and the prime meridian. */
  gridLabels: boolean;
  /** Part of the map last chosen for "Export → Area of the map", or null. */
  exportArea: MapArea | null;
  title: TitleSettings;
  legend: LegendSettings;
}

export const GRID_STEPS = [5, 10, 15, 20, 30, 45] as const;

export type FrameStyle = 'none' | 'simple' | 'double';
export const FRAME_STYLES = ['none', 'simple', 'double'] as const;

/**
 * The map's title box, in the exports and over the flat map. `x`, `y`: where its middle goes,
 * as a fraction of the picture (0–1).
 */
export interface TitleSettings {
  show: boolean;
  /** Empty: the project's name. */
  text: string;
  subtitle: string;
  font: string;
  /** Size multiplier (1 = a 34 px title on a 2048 px wide picture). */
  size: number;
  color: string;
  background: string;
  /** 0 = no box behind the text. */
  backgroundOpacity: number;
  frame: FrameStyle;
  x: number;
  y: number;
}

/** What the user changed of an automatic legend entry. */
export interface LegendEntryOverride {
  hidden?: boolean;
  text?: string;
}

/** The legend box: one entry per symbol, route style and region colour used on the map. */
export interface LegendSettings {
  show: boolean;
  title: string;
  size: number;
  x: number;
  y: number;
  /** By entry key (see legendEntries). */
  entries: Record<string, LegendEntryOverride>;
}

export const SCALE_POSITIONS = ['bottom-left', 'bottom-right', 'top-left', 'top-right'] as const;

export interface Project {
  version: 1;
  name: string;
  layers: Layer[];
  settings: Settings;
}

export const KIND_FOR_LAYER: Record<LayerType, Item['kind']> = {
  labels: 'label',
  routes: 'route',
  regions: 'region',
};

export const LAYER_TYPE_NAMES: Record<LayerType, string> = {
  labels: t('Nombres'),
  routes: t('Rutas'),
  regions: t('Regiones'),
};

let counter = 0;
export function uid(prefix = 'id'): string {
  counter++;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function defaultSettings(): Settings {
  return {
    radiusKm: 6371,
    unit: 'km',
    customUnitName: 'leguas',
    customUnitKm: 5.5727,
    showScale: true,
    scaleBackground: true,
    scalePosition: 'bottom-left',
    scaleSize: 1,
    scaleColor: '#222222',
    scaleSegments: 4,
    scaleNote: true,
    grid: false,
    gridStep: 15,
    gridColor: '#ffffff',
    gridOpacity: 0.45,
    gridLabels: true,
    exportArea: null,
    title: defaultTitle(),
    legend: defaultLegend(),
  };
}

export function defaultTitle(): TitleSettings {
  return { show: false, text: '', subtitle: '', font: 'Georgia, serif', size: 1, color: '#3b2a17', background: '#f3e6c4', backgroundOpacity: 0.9, frame: 'double', x: 0.5, y: 0.08 };
}

export function defaultLegend(): LegendSettings {
  return { show: false, title: t('Leyenda'), size: 1, x: 0.88, y: 0.78, entries: {} };
}

export function createLayer(type: LayerType, name?: string): Layer {
  return { id: uid('layer'), name: name ?? LAYER_TYPE_NAMES[type], type, visible: true, locked: false, opacity: 1, items: [] };
}

/** A new project with the default layer stack (bottom → top). */
export function createProject(name = t('Mi mundo')): Project {
  return {
    version: 1,
    name,
    layers: [
      createLayer('regions', t('Continentes')),
      createLayer('regions', t('Regiones')),
      createLayer('routes', t('Rutas')),
      createLayer('labels', t('Nombres')),
    ],
    settings: defaultSettings(),
  };
}

export type LabelPreset = 'continent' | 'region' | 'city' | 'capital' | 'sea';

export const LABEL_PRESETS: Record<LabelPreset, { name: string; props: Partial<LabelItem> }> = {
  continent: {
    name: t('Continente'),
    props: { size: 46, uppercase: true, spacing: 10, bold: true, italic: false, marker: 'none', color: '#3b2a17', halo: '#f3e6c4' },
  },
  region: {
    name: t('Región / reino'),
    props: { size: 26, uppercase: true, spacing: 4, bold: false, italic: false, marker: 'none', color: '#4a2f1a', halo: '#f3e6c4' },
  },
  city: {
    name: t('Ciudad'),
    props: { size: 16, uppercase: false, spacing: 0, bold: false, italic: false, marker: 'dot', color: '#1e1e1e', halo: '#ffffff' },
  },
  capital: {
    name: t('Capital'),
    props: { size: 19, uppercase: false, spacing: 0, bold: true, italic: false, marker: 'star', color: '#1e1e1e', halo: '#ffffff' },
  },
  sea: {
    name: t('Mar / océano'),
    props: { size: 30, uppercase: false, spacing: 6, bold: false, italic: true, marker: 'none', color: '#d8ecff', halo: '#14324f' },
  },
};

export function newLabel(u: number, v: number, text = t('Nuevo nombre'), preset: LabelPreset = 'city'): LabelItem {
  return {
    id: uid('label'),
    kind: 'label',
    u,
    v,
    text,
    size: 18,
    color: '#1e1e1e',
    halo: '#ffffff',
    font: 'Georgia, serif',
    bold: false,
    italic: false,
    uppercase: false,
    spacing: 0,
    rotation: 0,
    curve: 0,
    marker: 'none',
    preset,
    ...LABEL_PRESETS[preset].props,
  };
}

export function newRoute(points: UV[], name = t('Ruta')): RouteItem {
  const mode = TRAVEL_MODES[1];
  return {
    id: uid('route'),
    kind: 'route',
    name,
    points: points.map((p) => ({ u: p.u, v: p.v })),
    smooth: true,
    color: '#b3261e',
    width: 3,
    dash: 'dashed',
    arrow: false,
    showName: true,
    nameAlong: false,
    showDistance: false,
    showDuration: false,
    mode: mode.id,
    kmPerDay: mode.kmPerDay,
  };
}

export function newRegion(points: UV[], name = t('Región'), continent = false): RegionItem {
  return {
    id: uid('region'),
    kind: 'region',
    name,
    points: points.map((p) => ({ u: p.u, v: p.v })),
    smooth: false,
    fill: continent ? '#c9a227' : '#2e7dd7',
    fillOpacity: continent ? 0.15 : 0.3,
    stroke: continent ? '#6b4f12' : '#1b4f8f',
    strokeWidth: continent ? 3 : 2,
    dash: continent ? 'solid' : 'dashed',
    showName: true,
    showArea: false,
    font: 'Georgia, serif',
    labelSize: continent ? 34 : 22,
    labelColor: '#ffffff',
  };
}

export function findItem(project: Project, id: string): { layer: Layer; item: Item; index: number } | null {
  for (const layer of project.layers) {
    const index = layer.items.findIndex((i) => i.id === id);
    if (index >= 0) return { layer, item: layer.items[index], index };
  }
  return null;
}

export function findLayer(project: Project, id: string): Layer | undefined {
  return project.layers.find((l) => l.id === id);
}

/**
 * Picks the layer a new item of `kind` goes into: the preferred layer if its type fits,
 * otherwise the top-most layer of the right type (created if none exists).
 */
export function targetLayerFor(project: Project, kind: Item['kind'], preferredLayerId?: string | null): Layer {
  const pref = preferredLayerId ? findLayer(project, preferredLayerId) : undefined;
  if (pref && KIND_FOR_LAYER[pref.type] === kind) return pref;
  for (let i = project.layers.length - 1; i >= 0; i--) {
    if (KIND_FOR_LAYER[project.layers[i].type] === kind) return project.layers[i];
  }
  const type = (Object.keys(KIND_FOR_LAYER) as LayerType[]).find((t) => KIND_FOR_LAYER[t] === kind)!;
  const layer = createLayer(type);
  project.layers.push(layer);
  return layer;
}

export function addItem(project: Project, item: Item, preferredLayerId?: string | null): Layer {
  const layer = targetLayerFor(project, item.kind, preferredLayerId);
  layer.items.push(item);
  return layer;
}

export function removeItem(project: Project, id: string): boolean {
  const found = findItem(project, id);
  if (!found) return false;
  found.layer.items.splice(found.index, 1);
  return true;
}

export function removeLayer(project: Project, id: string): boolean {
  const i = project.layers.findIndex((l) => l.id === id);
  if (i < 0) return false;
  project.layers.splice(i, 1);
  return true;
}

/** Moves a layer up (+1, drawn later / on top) or down (-1). */
export function moveLayer(project: Project, id: string, delta: number): boolean {
  const i = project.layers.findIndex((l) => l.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= project.layers.length) return false;
  const [layer] = project.layers.splice(i, 1);
  project.layers.splice(j, 0, layer);
  return true;
}

/** Moves an item to another layer of a compatible type. */
export function moveItemToLayer(project: Project, itemId: string, layerId: string): boolean {
  const found = findItem(project, itemId);
  const dest = findLayer(project, layerId);
  if (!found || !dest || KIND_FOR_LAYER[dest.type] !== found.item.kind) return false;
  found.layer.items.splice(found.index, 1);
  dest.items.push(found.item);
  return true;
}

export function itemName(item: Item): string {
  return item.kind === 'label' ? item.text : item.name;
}

// ---------------------------------------------------------------- serialisation

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function num(x: unknown, fallback: number): number {
  return typeof x === 'number' && Number.isFinite(x) ? x : fallback;
}

/** Limits for imported data, so a corrupt or hostile project file cannot freeze the page. */
export const LIMITS = { text: 500, name: 200, short: 60, points: 5000, items: 5000, layers: 100 } as const;

/** A finite number clamped to [min, max]. */
function rng(x: unknown, fallback: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, num(x, fallback)));
}

/** u in [0, 1), untouched when it already is (no rounding noise). */
function wrapUnit(u: number): number {
  return u >= 0 && u < 1 ? u : ((u % 1) + 1) % 1;
}

function str(x: unknown, fallback: string, max: number = LIMITS.name): string {
  return (typeof x === 'string' ? x : fallback).slice(0, max);
}

/** Colours as the app writes them: hex, rgb()/hsl() with plain numbers, or a colour name. */
const COLOUR_RE = /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|hsl)a?\([\d\s.,%/+-]+\)|[a-z]{3,20})$/i;

/**
 * A colour, or the default. Colours go into the exported SVG and into style attributes:
 * anything else (";", ":", "url(") could carry other CSS, so it is not accepted.
 */
function colour(x: unknown, fallback: string): string {
  const c = typeof x === 'string' ? x.trim() : '';
  return c.length <= LIMITS.short && COLOUR_RE.test(c) ? c : fallback;
}

/** CSS font lists: family names, quotes, commas and spaces only (same reason as colours). */
const FONT_RE = /^[\p{L}\p{N} ,'"_-]+$/u;

function fontList(x: unknown, fallback: string): string {
  return typeof x === 'string' && x.length <= LIMITS.short && FONT_RE.test(x) ? x : fallback;
}

/** Only an embedded raster image: no remote URL (privacy) and no SVG (scripts). */
export function safeImageUrl(x: unknown): string | null {
  return typeof x === 'string' && /^data:image\/(png|jpeg|webp|gif|bmp|avif);base64,/i.test(x) ? x : null;
}

function bool(x: unknown, fallback: boolean): boolean {
  return typeof x === 'boolean' ? x : fallback;
}

function oneOf<T extends string>(x: unknown, values: readonly T[], fallback: T): T {
  return typeof x === 'string' && (values as readonly string[]).includes(x) ? (x as T) : fallback;
}

function parsePoints(x: unknown): UV[] {
  if (!Array.isArray(x)) return [];
  return x
    .slice(0, LIMITS.points)
    .filter(isObj)
    .map((p) => ({ u: num(p.u, NaN), v: num(p.v, NaN) }))
    .filter((p) => Number.isFinite(p.u) && Number.isFinite(p.v) && Math.abs(p.u) < 10)
    .map((p) => ({ u: p.u, v: Math.min(1, Math.max(0, p.v)) }));
}

const DASHES = ['solid', 'dashed', 'dotted'] as const;
const PRESETS = ['continent', 'region', 'city', 'capital', 'sea'] as const;

/**
 * Copies of items with new ids, moved by (du, dv), for duplicate and paste. Anything that is
 * not a valid item (e.g. pasted from elsewhere) is dropped.
 */
export function cloneItems(items: unknown[], du = 0, dv = 0): Item[] {
  return items
    .map(parseItem)
    .filter((i): i is Item => i !== null)
    .map((i) => {
      i.id = uid('item');
      if (i.kind === 'label') {
        i.u = wrapUnit(i.u + du);
        i.v = Math.min(1, Math.max(0, i.v + dv));
      } else {
        const room = dv > 0 ? 1 - Math.max(...i.points.map((p) => p.v)) : Math.min(...i.points.map((p) => p.v));
        const move = Math.sign(dv) * Math.min(Math.abs(dv), Math.max(0, room));
        i.points = i.points.map((p) => ({ u: p.u + du, v: p.v + move }));
        const shift = Math.floor(i.points[0].u);
        if (shift) for (const p of i.points) p.u -= shift;
      }
      return i;
    });
}

function parseItem(raw: unknown): Item | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, uid('item'), LIMITS.short);
  if (raw.kind === 'label') {
    const d = newLabel(0, 0);
    return {
      ...d,
      id,
      u: wrapUnit(num(raw.u, 0.5)),
      v: rng(raw.v, 0.5, 0, 1),
      text: str(raw.text, d.text, LIMITS.text),
      size: rng(raw.size, d.size, 4, 400),
      color: colour(raw.color, d.color),
      halo: colour(raw.halo, d.halo),
      font: fontList(raw.font, d.font),
      bold: bool(raw.bold, d.bold),
      italic: bool(raw.italic, d.italic),
      uppercase: bool(raw.uppercase, d.uppercase),
      spacing: rng(raw.spacing, d.spacing, -20, 100),
      rotation: rng(raw.rotation, 0, -360, 360),
      curve: rng(raw.curve, 0, -100, 100),
      marker: oneOf(raw.marker, MARKERS, d.marker),
      preset: oneOf(raw.preset, PRESETS, 'city'),
    };
  }
  if (raw.kind === 'route') {
    const d = newRoute([]);
    const points = parsePoints(raw.points);
    if (points.length < 2) return null;
    return {
      ...d,
      id,
      points,
      name: str(raw.name, d.name),
      smooth: bool(raw.smooth, d.smooth),
      color: colour(raw.color, d.color),
      width: rng(raw.width, d.width, 0.5, 100),
      dash: oneOf(raw.dash, DASHES, d.dash),
      arrow: bool(raw.arrow, d.arrow),
      showName: bool(raw.showName, d.showName),
      nameAlong: bool(raw.nameAlong, d.nameAlong),
      showDistance: bool(raw.showDistance, d.showDistance),
      showDuration: bool(raw.showDuration, d.showDuration),
      mode: str(raw.mode, d.mode, LIMITS.short),
      kmPerDay: rng(raw.kmPerDay, d.kmPerDay, 0.001, 1e9),
    };
  }
  if (raw.kind === 'region') {
    const d = newRegion([]);
    const points = parsePoints(raw.points);
    if (points.length < 3) return null;
    return {
      ...d,
      id,
      points,
      name: str(raw.name, d.name),
      smooth: bool(raw.smooth, d.smooth),
      fill: colour(raw.fill, d.fill),
      fillOpacity: Math.min(1, Math.max(0, num(raw.fillOpacity, d.fillOpacity))),
      stroke: colour(raw.stroke, d.stroke),
      strokeWidth: rng(raw.strokeWidth, d.strokeWidth, 0, 100),
      dash: oneOf(raw.dash, DASHES, d.dash),
      showName: bool(raw.showName, d.showName),
      showArea: bool(raw.showArea, d.showArea),
      font: fontList(raw.font, d.font),
      labelSize: rng(raw.labelSize, d.labelSize, 4, 400),
      labelColor: colour(raw.labelColor, d.labelColor),
      labelOffset: parseOffset(raw.labelOffset),
    };
  }
  return null;
}

/** A region's name offset: two finite numbers, at most a map width/height away. */
function parseOffset(raw: unknown): UV | undefined {
  if (!isObj(raw)) return undefined;
  const u = Number(raw.u);
  const v = Number(raw.v);
  if (!Number.isFinite(u) || !Number.isFinite(v)) return undefined;
  return { u: Math.max(-1, Math.min(1, u)), v: Math.max(-1, Math.min(1, v)) };
}

const unit01 = (x: unknown, d: number) => rng(x, d, 0, 1);

function parseTitle(raw: unknown): TitleSettings {
  const d = defaultTitle();
  if (!isObj(raw)) return d;
  return {
    show: bool(raw.show, d.show),
    text: str(raw.text, d.text),
    subtitle: str(raw.subtitle, d.subtitle),
    font: fontList(raw.font, d.font),
    size: rng(raw.size, d.size, 0.2, 5),
    color: colour(raw.color, d.color),
    background: colour(raw.background, d.background),
    backgroundOpacity: unit01(raw.backgroundOpacity, d.backgroundOpacity),
    frame: oneOf(raw.frame, FRAME_STYLES, d.frame),
    x: unit01(raw.x, d.x),
    y: unit01(raw.y, d.y),
  };
}

function parseLegend(raw: unknown): LegendSettings {
  const d = defaultLegend();
  if (!isObj(raw)) return d;
  const entries: Record<string, LegendEntryOverride> = {};
  if (isObj(raw.entries)) {
    for (const [key, v] of Object.entries(raw.entries).slice(0, 500)) {
      if (!isObj(v) || key.length > LIMITS.name) continue;
      const e: LegendEntryOverride = {};
      if (v.hidden === true) e.hidden = true;
      if (typeof v.text === 'string') e.text = v.text.slice(0, LIMITS.name);
      if (e.hidden || e.text !== undefined) entries[key] = e;
    }
  }
  return {
    show: bool(raw.show, d.show),
    title: str(raw.title, d.title),
    size: rng(raw.size, d.size, 0.2, 5),
    x: unit01(raw.x, d.x),
    y: unit01(raw.y, d.y),
    entries,
  };
}

/** An export area: u0 in [0, 1), up to a whole map width and height, never empty. */
export function parseArea(raw: unknown): MapArea | null {
  if (!isObj(raw)) return null;
  const [u0, u1, v0, v1] = [raw.u0, raw.u1, raw.v0, raw.v1].map(Number);
  if (![u0, u1, v0, v1].every(Number.isFinite)) return null;
  const du = Math.min(1, u1 - u0);
  const top = Math.max(0, Math.min(1, v0));
  const bottom = Math.max(0, Math.min(1, v1));
  if (!(du > 0.001) || !(bottom - top > 0.001)) return null;
  const start = wrapUnit(u0);
  return { u0: start, u1: start + du, v0: top, v1: bottom };
}

/** Parses and sanitises project JSON (from a file or the undo history). Throws on garbage. */
export function parseProject(input: unknown): Project {
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  if (!isObj(raw) || !Array.isArray(raw.layers)) throw new Error(t('El archivo no es un proyecto válido.'));
  const s = isObj(raw.settings) ? raw.settings : {};
  const d = defaultSettings();
  let budget: number = LIMITS.items;
  const layers: Layer[] = raw.layers.slice(0, LIMITS.layers).filter(isObj).map((l) => {
    const type = oneOf(l.type, ['labels', 'routes', 'regions'] as const, 'labels');
    const kind = KIND_FOR_LAYER[type];
    return {
      id: str(l.id, uid('layer'), LIMITS.short),
      name: str(l.name, LAYER_TYPE_NAMES[type]),
      type,
      visible: bool(l.visible, true),
      locked: bool(l.locked, false),
      opacity: Math.min(1, Math.max(0, num(l.opacity, 1))),
      items: (Array.isArray(l.items) ? l.items : [])
        .slice(0, Math.max(0, budget))
        .map((it) => (budget--, parseItem(it)))
        .filter((i): i is Item => i !== null && i.kind === kind),
    };
  });
  return {
    version: 1,
    name: str(raw.name, t('Mi mundo')),
    layers,
    settings: {
      radiusKm: num(s.radiusKm, d.radiusKm) > 0 ? rng(s.radiusKm, d.radiusKm, 1, 1e9) : d.radiusKm,
      unit: oneOf(s.unit, ['km', 'mi', 'leguas', 'custom'] as const, d.unit),
      customUnitName: str(s.customUnitName, d.customUnitName, LIMITS.short),
      customUnitKm: num(s.customUnitKm, d.customUnitKm) > 0 ? rng(s.customUnitKm, d.customUnitKm, 1e-6, 1e9) : d.customUnitKm,
      showScale: bool(s.showScale, d.showScale),
      scaleBackground: bool(s.scaleBackground, d.scaleBackground),
      scalePosition: oneOf(s.scalePosition, SCALE_POSITIONS, d.scalePosition),
      scaleSize: Math.min(4, Math.max(0.3, num(s.scaleSize, d.scaleSize))),
      scaleColor: colour(s.scaleColor, d.scaleColor),
      scaleSegments: Math.round(Math.min(10, Math.max(1, num(s.scaleSegments, d.scaleSegments)))),
      scaleNote: bool(s.scaleNote, d.scaleNote),
      grid: bool(s.grid, d.grid),
      gridStep: (GRID_STEPS as readonly number[]).includes(Number(s.gridStep)) ? Number(s.gridStep) : d.gridStep,
      gridColor: colour(s.gridColor, d.gridColor),
      gridOpacity: Math.min(1, Math.max(0.05, num(s.gridOpacity, d.gridOpacity))),
      gridLabels: bool(s.gridLabels, d.gridLabels),
      exportArea: parseArea(s.exportArea),
      title: parseTitle(s.title),
      legend: parseLegend(s.legend),
    },
  };
}

/** Saved-file format: the project plus the base map. */
export interface ProjectFile {
  app: 'globe-map-editor';
  project: Project;
  /** PNG/JPEG data URL of the uploaded map, or null for a generated one. */
  image: string | null;
  seed: number | null;
}

export function serializeProjectFile(project: Project, image: string | null, seed: number | null): string {
  const file: ProjectFile = { app: 'globe-map-editor', project, image, seed };
  return JSON.stringify(file);
}

export function parseProjectFile(text: string): ProjectFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(t('El archivo no es JSON válido.'));
  }
  if (!isObj(raw) || raw.app !== 'globe-map-editor') throw new Error(t('El archivo no es un proyecto de Globe Map Editor.'));
  const image = safeImageUrl(raw.image);
  const seed = typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? Math.floor(raw.seed) : null;
  return { app: 'globe-map-editor', project: parseProject(raw.project), image, seed };
}
