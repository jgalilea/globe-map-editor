/**
 * Reading projects from outside (a file, the saved session, a version, the clipboard): every
 * value is checked and limited, so a damaged or hostile file cannot freeze the page or slip
 * anything into it. And writing the project file.
 */
import { t } from '../i18n';
import type { UV } from '../geo';
import {
  FRAME_STYLES,
  GRID_STEPS,
  KIND_FOR_LAYER,
  LAYER_TYPE_NAMES,
  MARKERS,
  SCALE_POSITIONS,
  defaultLegend,
  defaultSettings,
  defaultTitle,
  newLabel,
  newRegion,
  newRoute,
  uid,
  type Item,
  type Layer,
  type LegendEntryOverride,
  type LegendSettings,
  type MapArea,
  type Project,
  type TitleSettings,
} from './project';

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
