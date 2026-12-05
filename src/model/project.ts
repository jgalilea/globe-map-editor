/**
 * The project's data: layers of names, routes and regions, and the map's settings. Their
 * types, default values and the operations on them. Reading files is in parse.ts.
 */
import { t } from '../i18n';
import type { UV } from '../geo';
import type { UnitId } from '../units';
import { TRAVEL_MODES } from '../units';

/** A rectangle of the map in map units, u0 ≤ u1 ≤ u0 + 1 and 0 ≤ v0 < v1 ≤ 1. */
export interface MapArea {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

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
