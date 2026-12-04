import threeLicense from '../node_modules/three/LICENSE?raw';
import gifencLicense from '../node_modules/gifenc/LICENSE.md?raw';
import tablerLicense from '../node_modules/@tabler/icons/LICENSE?raw';
import { LANGS, getLang, langTag, setLang, t, translateDefault, type Lang } from './i18n';
import { Editor, itemsBounds, type EditorHost, type Tool } from './editor';
import type { UV, XY } from './geo';
import { pathLength, polygonArea, uvToLatLon } from './geo';
import { History } from './history';
import type { Item, LabelItem, Layer, Marker, LayerType, Project, RegionItem, RouteItem } from './model';
import {
  KIND_FOR_LAYER,
  addItem,
  LABEL_PRESETS,
  LAYER_TYPE_NAMES,
  createLayer,
  createProject,
  defaultLegend,
  defaultSettings,
  defaultTitle,
  type LegendSettings,
  type TitleSettings,
  GRID_STEPS,
  newLabel,
  newRegion,
  applyStyle,
  findItem,
  itemStyle,
  type ItemStyle,
  findLayer,
  itemName,
  moveItemToLayer,
  moveLayer,
  newRoute,
  parseArea,
  parseProject,
  parseProjectFile,
  type ProjectFile,
  removeLayer,
  serializeProjectFile,
  type LabelPreset,
} from './model';
import { generatePlanetCanvas } from './procedural';
import { areaHeight, decorationBoxes, legendEntries, renderComposite, type Frame, type MapArea } from './render';
import { renderMapSvg } from './svg-export';
import { buildForm, download, h, slugify, type CustomControl, type FieldDef } from './dom';
import { TRAVEL_MODES, formatArea, formatDistance, formatDuration, formatNumber, resolveUnit, travelDays } from './units';
import { FlatView } from './views/flat';
import { GlobeView, defaultGlobeSettings as defaultGlobe, type GlobeSettings } from './views/globe';
import type { MapView } from './views/types';
import { createGlobeGif, renderGlobePng, type GifOptions } from './gif';
import { gifPlan } from './gif-plan';
import type { Pixels, WandOptions } from './wand';
import { icon, withIcon, type IconName } from './icons';
import { menuButton } from './menu';
import { THEMES, getTheme, onThemeChange, setTheme, type Theme } from './theme';
import { BASIC_FONTS, GOOGLE_FONT_GROUPS, cleanFamily, googleFamily, googleFontValue, loadGoogleFont } from './fonts';
import { MARKER_GROUPS, markerSvg } from './map-icons';
import { loadState, saveState } from './storage';
import { Backup, parseBackup, type BackupState } from './backup';
import { Tips } from './tips';
import { deleteVersion, listVersions, loadVersion, renameVersion, saveVersion, type VersionInfo } from './versions';

const MAX_WORKING_WIDTH = 4096;
/** Limits for uploads, so a huge or malicious file cannot exhaust the browser's memory. */
const MAX_IMAGE_SIDE = 16384;
const MAX_IMAGE_PIXELS = 134_217_728; // 128 MP
const MAX_FILE_BYTES = 200_000_000;
const STATE_KEY = 'autosave';
const DEFAULT_WAND: WandOptions = { tolerance: 50, detail: 3, fillHoles: true, maxPoints: 200 };
const DEFAULT_GIF: GifOptions = { size: 400, fps: 20, speed: 30, tilt: 23.5, elevation: 15 };
const IMAGE_KEY = 'autosave-image';

interface Autosave {
  version: 1;
  project: string;
  globe: GlobeSettings;
  gif: GifOptions;
  wand: WandOptions;
  snap?: boolean;
  backup?: BackupState;
  lonShift: number;
  view: 'flat' | 'globe';
  savedAt: number;
}
const MAX_EXPORT_WIDTH = 8192;

const TOOLS: Array<{ id: Tool; name: string; key: string; icon: IconName }> = [
  { id: 'select', name: t('Seleccionar'), key: 'v', icon: 'pointer' },
  { id: 'label', name: t('Nombre'), key: 't', icon: 'typography' },
  { id: 'route', name: t('Ruta'), key: 'r', icon: 'route' },
  { id: 'region', name: t('Región'), key: 'g', icon: 'polygon' },
  { id: 'wand', name: t('Varita'), key: 'w', icon: 'wand' },
  { id: 'measure', name: t('Medir'), key: 'm', icon: 'ruler-measure' },
];

const ITEM_ICONS: Record<Item['kind'], IconName> = { label: 'typography', route: 'route', region: 'polygon' };
const LAYER_ICONS: Record<LayerType, IconName> = { labels: 'typography', routes: 'route', regions: 'polygon' };
const KIND_NAMES: Record<Item['kind'], string> = { label: t('Nombre'), route: t('Ruta'), region: t('Región') };

const HINTS: Record<Tool, string> = {
  select: t('Clic para seleccionar · arrastra los puntos para editar · Alt+clic borra un punto'),
  label: t('Clic en el mapa para colocar un nombre'),
  route: t('Clic para añadir puntos · doble clic o Intro para terminar · Esc cancela'),
  region: t('Clic para añadir vértices · clic en el primero o Intro para cerrar · Esc cancela'),
  wand: t('Clic dentro de una zona del mapa para crear una región que sigue sus bordes'),
  measure: t('Clic en dos o más puntos para medir · Esc borra la medición'),
  area: t('Arrastra un rectángulo sobre el mapa para elegir la zona que quieres exportar'),
};

/** The same hints for touch screens (tap, hold, pinch and the on-screen buttons). */
const TOUCH_HINTS: Record<Tool, string> = {
  select: t('Toca para seleccionar · mantén pulsado un punto para borrarlo · pellizca para hacer zoom'),
  label: t('Toca el mapa para colocar un nombre'),
  route: t('Toca para añadir puntos y pulsa «Terminar» al acabar'),
  region: t('Toca para añadir vértices y pulsa «Terminar» para cerrar la región'),
  wand: t('Toca dentro de una zona del mapa para crear una región que sigue sus bordes'),
  measure: t('Toca dos o más puntos para medir la distancia'),
  area: t('Arrastra con un dedo para elegir la zona; con dos, mueve el mapa'),
};

/** Licences of the libraries bundled into the app (MIT asks to keep their notice with every copy). */
const THIRD_PARTY_LICENSES = [
  ['three.js', threeLicense],
  ['gifenc', gifencLicense],
  ['Tabler Icons', tablerLicense],
]
  .map(([name, text]) => `${name}\n\n${text.trim()}`)
  .join('\n\n----------------------------------------\n\n');

/** Touch is the main input (phones, tablets). */
const touchFirst = (): boolean => window.matchMedia('(pointer: coarse)').matches;

export class App implements EditorHost {
  project: Project = createProject();
  activeLayerId: string | null = null;
  readonly editor: Editor;
  readonly history: History;
  readonly composite: HTMLCanvasElement;
  private compositeCtx: CanvasRenderingContext2D;
  baseImage: CanvasImageSource | null = null;
  baseImageSize = { w: 2048, h: 1024 };
  baseImageDataUrl: string | null = null;
  seed: number | null = null;
  flat!: FlatView;
  globe: GlobeView | null = null;
  view: 'flat' | 'globe' = 'flat';
  gifOptions: GifOptions = { ...DEFAULT_GIF };
  lastGif: Blob | null = null;
  private renderQueued = 0;
  private els: Record<string, HTMLElement> = {};

  constructor(private root: HTMLElement) {
    this.composite = document.createElement('canvas');
    this.composite.width = 2048;
    this.composite.height = 1024;
    this.compositeCtx = this.composite.getContext('2d')!;
    this.editor = new Editor(this);
    this.activeLayerId = this.project.layers[this.project.layers.length - 1].id;
    this.history = new History(this.snapshot());
    this.buildLayout();
    this.refreshAll();
  }

  /** False until the saved session (or the default planet) is on screen. */
  isReady = false;

  /**
   * Shows the last saved map, or a generated planet when there is none. Until then the
   * viewport only shows "Cargando…", so no other map flashes on screen while reloading.
   */
  async init(): Promise<boolean> {
    let restored = false;
    try {
      restored = await this.restoreAutosave();
    } catch {
      restored = false;
    }
    if (!restored) {
      this.generatePlanet(7, false);
      this.renderCompositeNow();
      this.refreshAll();
    }
    this.isReady = true;
    this.els.viewport.classList.remove('loading');
    this.flat.requestRender();
    if (restored) this.toast(t('Se ha recuperado tu último mapa.'));
    return restored;
  }

  // ---------------------------------------------------------------- host API

  private pixelCache: { source: CanvasImageSource; pixels: Pixels } | null = null;

  imagePixels(): Pixels | null {
    const src = this.baseImage;
    if (!src) return null;
    if (this.pixelCache?.source === src) return this.pixelCache.pixels;
    const w = Math.min(2048, this.baseImageSize.w);
    const h = Math.round(w / 2);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, w, h);
    const pixels: Pixels = { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
    this.pixelCache = { source: src, pixels };
    return pixels;
  }

  notify(message: string, error = false): void {
    this.toast(message, error);
  }

  compositeWidth(): number {
    return this.composite.width;
  }

  changed(): void {
    if (this.renderQueued) return;
    this.renderQueued = requestAnimationFrame(() => {
      this.renderQueued = 0;
      this.renderCompositeNow();
      this.refreshInfo();
    });
  }

  commit(): void {
    if (this.renderQueued) {
      cancelAnimationFrame(this.renderQueued);
      this.renderQueued = 0;
    }
    this.renderCompositeNow();
    this.history.push(this.snapshot());
    this.scheduleSave();
    this.backup.changed();
    if (++this.commits === 40) this.tips.offer('versions', t('Antes de un cambio grande, guarda una copia en Archivo → Versiones guardadas, para poder volver.'));
    this.refreshLayers();
    this.refreshInfo();
    this.refreshToolbar();
    // New symbols, route styles or region colours: the legend's list of entries changes.
    if (this.project.settings.legend.show && this.legendKeys() !== this.shownLegendKeys) this.refreshDecorations();
  }

  /** The legend entries listed in the panel, to rebuild it only when they change. */
  private shownLegendKeys = '';

  private legendKeys(): string {
    return legendEntries(this.project)
      .map((e) => e.key)
      .join('|');
  }

  /** First-time tips about things that are easy to miss. */
  readonly tips = new Tips();
  /** Keeping the work: asks the browser to keep it, and reminds to download a copy. */
  readonly backup = new Backup(this.tips, () => this.saveProject());
  /** Changes made in this visit (the tip about saved versions waits for real work). */
  private commits = 0;

  /** A tip for what was just selected, if it has one not seen yet. */
  private offerSelectionTip(): void {
    const item = this.editor.selected;
    if (!item || this.editor.selectedIds.length !== 1) return;
    const all = this.project.layers.flatMap((l) => l.items);
    if (item.kind === 'label') this.tips.offer('curve', t('«Curva» dobla un nombre en arco, para mares y cordilleras.'));
    else if (item.kind === 'route') this.tips.offer('along', t('«Texto siguiendo la ruta» hace que el nombre se curve con la línea, como el de un río.'));
    if (all.filter((i) => i.kind === item.kind).length >= 3) {
      this.tips.offer('style', t('La brocha copia el aspecto de este elemento para pegarlo en otros del mismo tipo.'));
    }
    if (all.length >= 15) {
      this.tips.offer('search', touchFirst() ? t('Busca por nombre en la lista de capas; el botón «Verlo en el mapa» lleva el mapa hasta lo seleccionado.') : t('Busca por nombre en la lista de capas; la tecla F lleva el mapa hasta lo seleccionado.'));
    }
  }

  selectionChanged(): void {
    this.refreshLayers();
    this.refreshProps();
    this.offerSelectionTip();
    if (this.editor.selected) this.showTab('props');
    // On a phone, a new name needs its text typed in the properties panel: open it.
    const item = this.editor.selected;
    const total = this.project.layers.reduce((n, l) => n + l.items.length, 0);
    if (this.compact && item?.kind === 'label' && total > this.itemCount) this.openDrawer('right');
    this.itemCount = total;
  }

  private itemCount = 0;
  private hintTimer = 0;
  /** Text typed in the layer list's search box: only the items whose name contains it show. */
  private layerFilter = '';

  toolChanged(): void {
    this.refreshToolbar();
    if (this.editor.tool === 'route' || this.editor.tool === 'region') {
      this.tips.offer(
        'snap',
        touchFirst()
          ? t('Los puntos se pegan a los bordes de las regiones y rutas cercanas (imán). Se quita con la casilla «Imán».')
          : t('Los puntos se pegan a los bordes de las regiones y rutas cercanas (imán). Mantén Alt para soltarlos, o quita la casilla «Imán».'),
      );
    }
    if (this.editor.tool === 'measure') this.showTab('props');
  }

  measureChanged(): void {
    this.refreshMeasure();
    this.refreshPropsPane();
  }

  cursorMoved(uv: UV | null): void {
    const el = this.els.status;
    if (!el) return;
    el.hidden = !uv;
    if (!uv) return;
    const ll = uvToLatLon({ u: ((uv.u % 1) + 1) % 1, v: uv.v });
    const lat = `${formatNumber(Math.abs(ll.lat), 2)}° ${ll.lat >= 0 ? 'N' : 'S'}`;
    const lon = `${formatNumber(Math.abs(ll.lon), 2)}° ${ll.lon >= 0 ? 'E' : t('O')}`;
    el.textContent = `${lat}  ${lon}`;
  }

  redrawOverlay(): void {
    this.activeView().requestRender();
    this.refreshDrawActions();
  }

  /** Narrow screens (phones, tablets in portrait): side panels become drawers. */
  private compactQuery = window.matchMedia('(max-width: 900px)');

  get compact(): boolean {
    return this.compactQuery.matches;
  }

  /** Opens one side panel as a drawer (compact layout), closing the other. */
  openDrawer(side: 'left' | 'right' | null): void {
    this.els.left.classList.toggle('open', side === 'left');
    this.els.right.classList.toggle('open', side === 'right');
    this.els.main.classList.toggle('drawer-open', side !== null);
    if (side) this.drawerOpenedAt = performance.now();
  }

  /** When the last drawer opened: the click of the same tap must not close it on the backdrop. */
  private drawerOpenedAt = 0;

  /** Finish / undo point / cancel buttons while drawing: the touch version of Enter, Backspace, Esc. */
  private refreshDrawActions(): void {
    const bar = this.els.drawActions;
    if (!bar) return;
    const drawing = this.editor.drawingCount;
    const measuring = this.editor.tool === 'measure' && this.editor.measure.length > 0;
    bar.hidden = !drawing && !measuring;
    const min = this.editor.tool === 'route' ? 2 : 3;
    (this.els.drawFinish as HTMLButtonElement).hidden = !drawing;
    (this.els.drawFinish as HTMLButtonElement).disabled = drawing < min;
  }

  // ---------------------------------------------------------------- state

  snapshot(): string {
    return JSON.stringify(this.project);
  }

  private restore(state: string): void {
    this.project = parseProject(state);
    if (this.editor.selectedId && !findItem(this.project, this.editor.selectedId)) this.editor.selectedId = null;
    if (!this.activeLayerId || !findLayer(this.project, this.activeLayerId)) {
      this.activeLayerId = this.project.layers[this.project.layers.length - 1]?.id ?? null;
    }
    this.renderCompositeNow();
    this.refreshAll();
  }

  undo(): void {
    const s = this.history.undo();
    if (s) {
      this.restore(s);
      this.scheduleSave();
    }
  }

  redo(): void {
    const s = this.history.redo();
    if (s) {
      this.restore(s);
      this.scheduleSave();
    }
  }

  activeView(): MapView {
    return this.view === 'globe' && this.globe ? this.globe : this.flat;
  }

  private workingSize(w: number): { w: number; h: number } {
    const maxTex = this.globe?.maxTextureSize ?? 4096;
    const width = Math.max(512, Math.min(MAX_WORKING_WIDTH, maxTex, w));
    return { w: width, h: Math.round(width / 2) };
  }

  private resizeComposite(): void {
    const { w, h } = this.workingSize(this.baseImageSize.w);
    if (this.composite.width !== w || this.composite.height !== h) {
      this.composite.width = w;
      this.composite.height = h;
      if (this.globe) {
        // Size change needs a fresh GPU texture.
        this.globe.texture.dispose();
      }
    }
  }

  renderCompositeNow(): void {
    renderComposite(this.compositeCtx, {
      width: this.composite.width,
      height: this.composite.height,
      image: this.baseImage,
      project: this.project,
    });
    this.flat?.textureChanged();
    this.globe?.textureChanged();
    this.loadLabelFonts();
  }

  /** Google fonts already asked for (so each one is requested and reported once). */
  private requestedFonts = new Set<string>();

  /** Downloads the Google fonts used by labels and regions, and redraws the map when each arrives. */
  private loadLabelFonts(): void {
    const fonts = this.project.layers.flatMap((l) => l.items).flatMap((i) => (i.kind === 'route' ? [] : [i.font]));
    if (this.project.settings.title.show || this.project.settings.legend.show) fonts.push(this.project.settings.title.font);
    {
      for (const font of fonts) {
        const fam = googleFamily(font);
        if (!fam || this.requestedFonts.has(fam)) continue;
        this.requestedFonts.add(fam);
        void loadGoogleFont(fam).then((ok) => {
          if (ok) this.renderCompositeNow();
          else {
            // Reported once per session; the fallback font is used meanwhile.
            this.toast(t('No se pudo descargar la fuente «{0}» de Google Fonts; se usa una parecida.', fam), true);
          }
        });
      }
    }
  }

  /** Full-resolution map with every visible layer (and the scale bar), as PNG. */
  exportMapCanvas(maxWidth = MAX_EXPORT_WIDTH): HTMLCanvasElement {
    const w = Math.max(1024, Math.min(maxWidth, this.baseImageSize.w));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = Math.round(w / 2);
    renderComposite(canvas.getContext('2d')!, {
      width: canvas.width,
      height: canvas.height,
      image: this.baseImage,
      project: this.project,
      includeScale: true,
    });
    return canvas;
  }

  async exportMapPng(): Promise<void> {
    const canvas = this.exportMapCanvas();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (blob) download(blob, t('{0}-mapa.png', slugify(this.project.name)));
    this.offerExportTip();
  }

  /** After a first export without them: the title and legend exist. */
  private offerExportTip(): void {
    const st = this.project.settings;
    if (!st.title.show && !st.legend.show) this.tips.offer('legend', t('Puedes añadir un título y una leyenda a la imagen en Planeta → Título y leyenda.'));
  }

  /** The flat map as SVG: each layer a group, text as text, the base image embedded. */
  exportMapSvg(): void {
    const w = Math.max(1024, Math.min(MAX_EXPORT_WIDTH, this.baseImageSize.w));
    const svg = renderMapSvg(this.project, this.baseImage, w);
    download(new Blob([svg], { type: 'image/svg+xml' }), t('{0}-mapa.svg', slugify(this.project.name)));
    this.offerExportTip();
  }

  /** Output width of an area export, in pixels (set from the area's own resolution when chosen). */
  private areaWidth = 2048;

  /** "Export → Area of the map…": the flat map, where a rectangle is dragged to choose it. */
  startAreaExport(): void {
    this.setView('flat');
    if (this.compact) this.openDrawer(null);
    this.editor.select(null);
    this.editor.setTool('area');
    const a = this.project.settings.exportArea;
    if (a) this.areaWidth = this.defaultAreaWidth(a);
    this.refreshAreaBar();
  }

  /** The rectangle dragged with the area tool, from flat-view screen corners to map units. */
  areaChosen(b: { x0: number; y0: number; x1: number; y1: number }): void {
    if (Math.abs(b.x1 - b.x0) < 8 || Math.abs(b.y1 - b.y0) < 8) return;
    const f = this.flat;
    const toU = (x: number) => (x - f.ox) / f.mapW + f.lonShift;
    const toV = (y: number) => Math.max(0, Math.min(1, (y - f.oy) / (f.mapW / 2)));
    let u0 = toU(Math.min(b.x0, b.x1));
    let u1 = toU(Math.max(b.x0, b.x1));
    // The whole map in view: no further than its edges.
    if (f.fitsWidth()) {
      u0 = Math.max(f.lonShift, u0);
      u1 = Math.min(f.lonShift + 1, u1);
    }
    u1 = Math.min(u1, u0 + 1);
    const area = parseArea({ u0, u1, v0: toV(Math.min(b.y0, b.y1)), v1: toV(Math.max(b.y0, b.y1)) });
    if (!area) return;
    this.project.settings.exportArea = area;
    this.areaWidth = this.defaultAreaWidth(area);
    this.commit();
  }

  /** As many pixels as the map image has in that area (at least 1024, at most the export limit). */
  private defaultAreaWidth(a: MapArea): number {
    return Math.round(Math.min(MAX_EXPORT_WIDTH, Math.max(1024, (a.u1 - a.u0) * this.baseImageSize.w)));
  }

  /** Size of the area export, kept within the export limit on both sides. */
  private areaSize(a: MapArea): { w: number; h: number } {
    let w = Math.round(Math.min(MAX_EXPORT_WIDTH, Math.max(200, this.areaWidth)));
    let hgt = areaHeight(w, a);
    if (hgt > MAX_EXPORT_WIDTH) {
      w = Math.max(1, Math.floor((w * MAX_EXPORT_WIDTH) / hgt));
      hgt = areaHeight(w, a);
    }
    return { w, h: hgt };
  }

  /** The chosen area with every visible layer and the scale bar. */
  exportAreaCanvas(): HTMLCanvasElement | null {
    const a = this.project.settings.exportArea;
    if (!a) return null;
    const { w, h: hgt } = this.areaSize(a);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = hgt;
    renderComposite(canvas.getContext('2d')!, { width: w, height: hgt, image: this.baseImage, project: this.project, includeScale: true, area: a });
    return canvas;
  }

  async exportAreaPng(): Promise<void> {
    const canvas = this.exportAreaCanvas();
    if (!canvas) return;
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (blob) download(blob, t('{0}-zona.png', slugify(this.project.name)));
  }

  exportAreaSvg(): void {
    const a = this.project.settings.exportArea;
    if (!a) return;
    const svg = renderMapSvg(this.project, this.baseImage, this.areaSize(a).w, true, a);
    download(new Blob([svg], { type: 'image/svg+xml' }), t('{0}-zona.svg', slugify(this.project.name)));
  }

  /** The bar over the map while choosing an area: its size, the image width and the downloads. */
  private buildAreaBar(): HTMLElement {
    const width = h('input', { type: 'number', class: 'exact', min: 200, max: MAX_EXPORT_WIDTH, step: 1, testid: 'area-width', title: t('Ancho de la imagen en píxeles') });
    width.addEventListener('change', () => {
      const v = Number(width.value);
      if (Number.isFinite(v) && v > 0) this.areaWidth = v;
      this.refreshAreaBar();
    });
    this.els.areaWidth = width;
    this.els.areaInfo = h('span', { class: 'area-info', testid: 'area-info' });
    this.els.areaSize = h('span', { class: 'muted area-size', testid: 'area-size' });
    this.els.areaPng = h('button', { class: 'primary', testid: 'area-png', title: t('Descargar la zona como imagen PNG'), onclick: () => void this.exportAreaPng() }, ...withIcon('photo-down', 'PNG'));
    this.els.areaSvg = h('button', { testid: 'area-svg', title: t('Descargar la zona como SVG'), onclick: () => this.exportAreaSvg() }, ...withIcon('file-vector', 'SVG'));
    this.els.areaWidthBox = h('label', { class: 'area-width', title: t('Ancho de la imagen en píxeles') }, width, this.els.areaSize);
    const close = h('button', { class: 'icon', testid: 'area-close', title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: () => this.editor.setTool('select') }, icon('x', 16));
    const bar = h('div', { class: 'draw-actions area-actions', testid: 'area-actions', hidden: true }, icon('crop', 18), this.els.areaInfo, this.els.areaWidthBox, this.els.areaPng, this.els.areaSvg, close);
    this.els.areaBar = bar;
    return bar;
  }

  private refreshAreaBar(): void {
    const bar = this.els.areaBar;
    if (!bar) return;
    bar.hidden = this.editor.tool !== 'area';
    const a = this.project.settings.exportArea;
    (this.els.areaPng as HTMLButtonElement).disabled = !a;
    (this.els.areaSvg as HTMLButtonElement).disabled = !a;
    this.els.areaWidthBox.hidden = !a;
    if (!a) {
      this.els.areaInfo.textContent = t('Arrastra sobre el mapa para elegir la zona');
      return;
    }
    const deg = (x: number) => formatNumber(x, x < 10 ? 1 : 0);
    this.els.areaInfo.textContent = `${deg((a.u1 - a.u0) * 360)}° × ${deg((a.v1 - a.v0) * 180)}°`;
    const { w, h: hgt } = this.areaSize(a);
    const input = this.els.areaWidth as HTMLInputElement;
    if (document.activeElement !== input) input.value = String(w);
    this.els.areaSize.textContent = `× ${hgt} px`;
  }

  /** The planet as PNG, rendered off-screen so it works from either view. */
  globePngDataUrl(size = 1600): string {
    const look = this.globe?.settings ?? this.pendingGlobe ?? defaultGlobe();
    const view = this.globe
      ? {
          camera: this.globe.camera.position.clone().sub(this.globe.controls.target),
          spin: this.globe.globe.spinGroup.rotation.y,
        }
      : undefined;
    return renderGlobePng(this.composite, look, size, view);
  }

  exportGlobePng(): void {
    try {
      download(this.globePngDataUrl(), t('{0}-globo.png', slugify(this.project.name)));
    } catch (err) {
      this.toast(t('No se pudo crear la imagen del globo: {0}', (err as Error).message), true);
    }
  }

  saveProject(): void {
    const json = serializeProjectFile(this.project, this.baseImageDataUrl, this.seed);
    download(new Blob([json], { type: 'application/json' }), `${slugify(this.project.name)}.globe.json`);
    this.backup.saved();
    this.scheduleSave();
  }

  async openProjectText(text: string): Promise<void> {
    await this.applyProjectFile(parseProjectFile(text));
    // It came from a file: that file is the copy.
    this.backup.saved();
    this.scheduleSave(true);
    this.toast(t('Proyecto cargado.'));
  }

  private async applyProjectFile(file: ProjectFile): Promise<void> {
    if (file.image) await this.loadImageUrl(file.image, false);
    else this.generatePlanet(file.seed ?? 7, false);
    this.project = file.project;
    this.editor.selectedId = null;
    this.activeLayerId = this.project.layers[this.project.layers.length - 1]?.id ?? null;
    this.history.reset(this.snapshot());
    this.renderCompositeNow();
    this.refreshAll();
  }

  // ---------------------------------------------------------------- autosave

  private saveTimer = 0;
  private imageDirty = true;
  private saveWarned = false;
  /** Resolves when the pending autosave has been written (used by tests). */
  saved: Promise<void> = Promise.resolve();

  /** Saves the work in the browser shortly after a change. `image` also saves the map image. */
  scheduleSave(image = false): void {
    if (image) this.imageDirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => (this.saved = this.saveNow()), 300);
  }

  async saveNow(): Promise<void> {
    clearTimeout(this.saveTimer);
    const state: Autosave = {
      version: 1,
      project: this.snapshot(),
      globe: this.globe?.settings ?? this.pendingGlobe ?? defaultGlobe(),
      gif: { ...this.gifOptions },
      wand: { ...this.editor.wandOptions },
      snap: this.editor.snapEnabled,
      backup: this.backup.state,
      lonShift: this.flat.lonShift,
      view: this.view,
      savedAt: Date.now(),
    };
    try {
      if (this.imageDirty) {
        await saveState(IMAGE_KEY, { image: this.baseImageDataUrl, seed: this.seed });
        this.imageDirty = false;
      }
      await saveState(STATE_KEY, state);
    } catch (err) {
      if (!this.saveWarned) {
        this.saveWarned = true;
        this.toast(t('No se pudo guardar automáticamente en el navegador ({0}). Usa «Archivo → Guardar proyecto» para no perder el trabajo.', (err as Error).message), true);
      }
    }
  }

  /** Restores the last session saved in this browser. Returns true if there was one. */
  async restoreAutosave(): Promise<boolean> {
    let state: Autosave | undefined;
    let image: { image: string | null; seed: number | null } | undefined;
    try {
      [state, image] = await Promise.all([loadState<Autosave>(STATE_KEY), loadState<{ image: string | null; seed: number | null }>(IMAGE_KEY)]);
    } catch {
      return false;
    }
    if (!state || !image) return false;
    try {
      await this.applyProjectFile({ app: 'globe-map-editor', project: parseProject(state.project), image: image.image, seed: image.seed });
    } catch {
      return false;
    }
    this.imageDirty = false;
    Object.assign(this.gifOptions, state.gif ?? {});
    Object.assign(this.editor.wandOptions, state.wand ?? {});
    this.syncWandOptions();
    this.editor.snapEnabled = state.snap ?? true;
    this.backup.state = parseBackup(state.backup);
    (this.els.snap as HTMLInputElement).checked = this.editor.snapEnabled;
    this.syncCentreControl();
    this.pendingGlobe = { ...defaultGlobe(), ...(state.globe ?? {}) };
    this.globe?.applySettings(this.pendingGlobe);
    this.flat.setLonShift(state.lonShift ?? 0);
    this.refreshAll();
    if (state.view === 'globe') this.setView('globe');
    return true;
  }

  /** Starts over with an empty project and a generated planet. */
  async newProject(): Promise<void> {
    if (!confirm(t('¿Empezar un mapa nuevo? Se borrará el trabajo actual de este navegador (guárdalo antes con «Archivo → Guardar proyecto» si lo quieres conservar).'))) return;
    // Reset synchronously (no await before this point), then overwrite the saved session.
    clearTimeout(this.saveTimer);
    this.project = createProject();
    this.backup.state = parseBackup(null);
    this.editor.selectedId = null;
    this.editor.drawing = [];
    this.editor.measure = [];
    this.activeLayerId = this.project.layers[this.project.layers.length - 1].id;
    this.generatePlanet(7);
    this.flat.setLonShift(0);
    this.flat.fit();
    this.history.reset(this.snapshot());
    this.renderCompositeNow();
    this.refreshAll();
    this.imageDirty = true;
    this.saved = this.saveNow();
    await this.saved;
    this.toast(t('Nuevo mapa.'));
  }

  generatePlanet(seed: number, reset = true): void {
    const canvas = generatePlanetCanvas(1024, 512, seed);
    this.baseImage = canvas;
    this.baseImageSize = { w: 2048, h: 1024 };
    this.baseImageDataUrl = null;
    this.seed = seed;
    this.resizeComposite();
    if (reset) {
      this.renderCompositeNow();
      this.scheduleSave(true);
    }
  }

  loadImageUrl(url: string, notify = true): Promise<void> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const tooLarge = this.imageTooLarge(img.naturalWidth, img.naturalHeight);
        if (tooLarge) {
          reject(new Error(tooLarge));
          return;
        }
        this.baseImage = img;
        this.baseImageSize = { w: img.naturalWidth, h: img.naturalHeight };
        this.baseImageDataUrl = url.startsWith('data:') ? url : null;
        this.seed = null;
        this.resizeComposite();
        this.renderCompositeNow();
        this.flat.fit();
        if (notify) this.scheduleSave(true);
        const ratio = img.naturalWidth / img.naturalHeight;
        if (notify) {
          if (Math.abs(ratio - 2) > 0.05) {
            this.toast(
              t('Imagen cargada ({0}×{1}). Se ha adaptado a proporción 2:1 (equirectangular) para envolver el planeta.', img.naturalWidth, img.naturalHeight),
            );
          } else this.toast(t('Imagen cargada ({0}×{1}).', img.naturalWidth, img.naturalHeight));
        }
        resolve();
      };
      img.onerror = () => reject(new Error(t('No se pudo leer la imagen.')));
      img.src = url;
    });
  }

  /** Error message if an image is too big to handle safely in the browser, else null. */
  imageTooLarge(w: number, h: number): string | null {
    if (w * h > MAX_IMAGE_PIXELS || Math.max(w, h) > MAX_IMAGE_SIDE) {
      return t('La imagen es demasiado grande ({0}×{1}). El máximo es {2} px de lado y {3} megapíxeles; redúcela antes de subirla.', w, h, MAX_IMAGE_SIDE, Math.round(MAX_IMAGE_PIXELS / 1e6));
    }
    if (w < 2 || h < 2) return t('La imagen está vacía.');
    return null;
  }

  async loadImageFile(file: File): Promise<void> {
    if (file.size > MAX_FILE_BYTES) {
      this.toast(t('El archivo pesa demasiado ({0} MB, máximo {1} MB).', Math.round(file.size / 1e6), MAX_FILE_BYTES / 1e6), true);
      return;
    }
    if (!file.type.startsWith('image/')) {
      if (file.name.endsWith('.json')) return this.openProjectText(await file.text());
      this.toast(t('El archivo no es una imagen.'), true);
      return;
    }
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    await this.loadImageUrl(url);
    if (this.project.name === t('Mi mundo')) {
      this.project.name = file.name.replace(/\.[^.]+$/, '') || t('Mi mundo');
      (this.els.projectName as HTMLInputElement).value = this.project.name;
    }
  }

  ensureGlobe(): GlobeView {
    if (!this.globe) {
      this.globe = new GlobeView(this.els.globeView, this.composite, (ctx, view) => this.editor.drawOverlay(ctx, view));
      // Keep the settings chosen (or restored) before the globe existed.
      if (this.pendingGlobe) this.globe.applySettings(this.pendingGlobe);
      this.pendingGlobe = null;
      this.editor.attach(this.globe);
      this.resizeComposite();
      this.renderCompositeNow();
      // Re-bind the "Globo" panel to the live settings.
      this.refreshGlobeSettings();
    }
    return this.globe;
  }

  setView(view: 'flat' | 'globe'): void {
    if (view === 'globe') {
      try {
        this.ensureGlobe();
      } catch (err) {
        this.toast(t('No se pudo iniciar WebGL: {0}', (err as Error).message), true);
        return;
      }
    }
    this.view = view;
    // The area is chosen on the flat map.
    if (view === 'globe' && this.editor.tool === 'area') this.editor.setTool('select');
    this.els.flatView.hidden = view !== 'flat';
    this.els.globeView.hidden = view !== 'globe';
    this.flat.setActive(view === 'flat');
    this.globe?.setActive(view === 'globe');
    this.root.dataset.view = view;
    this.els.centreControl.hidden = view !== 'flat';
    this.refreshToolbar();
    this.scheduleSave();
  }

  /** Marks a layer as active without rebuilding the list (that would steal focus from its inputs). */
  setActiveLayer(id: string): void {
    this.activeLayerId = id;
    for (const el of this.els.layers.querySelectorAll<HTMLElement>('[data-testid="layer"]')) {
      el.classList.toggle('active', el.dataset.layerId === id);
      const opts = el.querySelector<HTMLElement>('.layer-opts');
      if (opts) opts.hidden = el.dataset.layerId !== id;
    }
  }

  addLayer(type: LayerType): Layer {
    const n = this.project.layers.filter((l) => l.type === type).length + 1;
    const layer = createLayer(type, `${LAYER_TYPE_NAMES[type]} ${n}`);
    this.project.layers.push(layer);
    this.activeLayerId = layer.id;
    this.commit();
    return layer;
  }

  toast(message: string, error = false): void {
    const el = h('div', { class: `toast${error ? ' error' : ''}`, text: message, testid: 'toast', role: 'status' });
    document.body.append(el);
    setTimeout(() => el.remove(), 4500);
  }

  // ---------------------------------------------------------------- layout

  private buildLayout(): void {
    const fileInput = h('input', { type: 'file', accept: 'image/*,.json', hidden: true, testid: 'file-input' });
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      fileInput.value = '';
      if (f) await this.loadImageFile(f).catch((e: Error) => this.toast(e.message, true));
    });
    const projectInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, testid: 'project-input' });
    projectInput.addEventListener('change', async () => {
      const f = projectInput.files?.[0];
      projectInput.value = '';
      if (f) await this.openProjectText(await f.text()).catch((e: Error) => this.toast(e.message, true));
    });

    const projectName = h('input', { type: 'text', class: 'project-name', value: this.project.name, testid: 'project-name', title: t('Nombre del mundo') });
    projectName.addEventListener('change', () => {
      this.project.name = projectName.value.trim() || t('Mi mundo');
      this.commit();
    });
    this.els.projectName = projectName;

    const toolButtons = TOOLS.map((tool) =>
      h('button', {
        class: 'tool',
        testid: `tool-${tool.id}`,
        title: `${tool.name} (${tool.key.toUpperCase()})`,
        'aria-label': tool.name,
        onclick: () => this.editor.setTool(tool.id),
        'data-tool': tool.id,
      }, ...withIcon(tool.icon, tool.name)),
    );
    this.els.tools = h('div', { class: 'segmented tools', role: 'toolbar', 'aria-label': t('Herramientas') }, ...toolButtons);

    const presetSelect = h('select', { testid: 'label-preset', title: t('Tipo de nombre') });
    for (const [id, p] of Object.entries(LABEL_PRESETS)) presetSelect.append(h('option', { value: id, text: p.name }));
    presetSelect.value = this.editor.labelPreset;
    presetSelect.addEventListener('change', () => (this.editor.labelPreset = presetSelect.value as LabelPreset));
    this.els.presetSelect = presetSelect;
    this.els.labelOptions = h('label', { class: 'tool-option', testid: 'label-options' }, h('span', { class: 'muted', text: t('Tipo de nombre') }), presetSelect);

    const wo = this.editor.wandOptions;
    const num = (value: number, min: number, max: number, step: number, testid: string, title: string, set: (v: number) => void) => {
      const input = h('input', { type: 'number', min, max, step, value: String(value), testid, title, class: 'exact' });
      input.addEventListener('input', () => {
        const v = Number(input.value);
        if (input.value !== '' && Number.isFinite(v)) set(Math.min(max, Math.max(min, v)));
        this.scheduleSave();
      });
      return input;
    };
    const holes = h('input', { type: 'checkbox', checked: wo.fillHoles, testid: 'wand-holes' });
    const wandReset = h('button', {
      class: 'icon ghost reset',
      title: t('Restablecer valores predeterminados (tolerancia {0}, simplificar {1})', DEFAULT_WAND.tolerance, DEFAULT_WAND.detail),
      testid: 'wand-reset',
      onclick: () => {
        Object.assign(wo, DEFAULT_WAND);
        this.syncWandOptions();
        this.scheduleSave();
      },
    }, icon('restore', 14));
    holes.addEventListener('change', () => {
      wo.fillHoles = holes.checked;
      this.scheduleSave();
    });
    this.els.wandOptions = h(
      'div',
      { class: 'wand-options', testid: 'wand-options' },
      h('label', { class: 'tool-option', title: t('Cuánto puede variar el color dentro de la zona (0–255)') }, h('span', { class: 'muted', text: t('Tolerancia') }), num(wo.tolerance, 0, 255, 2, 'wand-tolerance', t('Tolerancia de color (0–255)'), (v) => (wo.tolerance = v))),
      h('label', { class: 'tool-option', title: t('Simplificación del contorno en píxeles: más alto = menos vértices') }, h('span', { class: 'muted', text: t('Simplificar') }), num(wo.detail, 0.5, 20, 0.5, 'wand-detail', t('Simplificación (px)'), (v) => (wo.detail = v))),
      h('label', { class: 'tool-option check', title: t('Ignorar lagos, textos y huecos dentro de la zona') }, holes, h('span', { text: t('Rellenar huecos') })),
      wandReset,
    );
    const snap = h('input', { type: 'checkbox', checked: this.editor.snapEnabled, testid: 'snap' });
    snap.addEventListener('change', () => {
      this.editor.snapEnabled = snap.checked;
      this.scheduleSave();
    });
    this.els.snap = snap;
    this.els.snapOptions = h(
      'label',
      { class: 'tool-option check', testid: 'snap-options', title: t('Los puntos se pegan a los vértices y bordes de otras regiones y rutas, y siguen el borde entre dos puntos pegados a él. Alt al hacer clic: sin imán.') },
      snap,
      icon('magnet', 15),
      h('span', { text: t('Imán') }),
    );
    this.els.toolOptions = h('div', { class: 'tool-options floating', testid: 'tool-options' }, this.els.labelOptions, this.els.wandOptions, this.els.snapOptions);

    this.els.undo = h('button', { class: 'icon', title: t('Deshacer (Ctrl+Z)'), 'aria-label': t('Deshacer'), testid: 'undo', onclick: () => this.undo() }, icon('arrow-back-up', 18));
    this.els.redo = h('button', { class: 'icon', title: t('Rehacer (Ctrl+Y)'), 'aria-label': t('Rehacer'), testid: 'redo', onclick: () => this.redo() }, icon('arrow-forward-up', 18));
    this.els.btnFlat = h('button', { testid: 'view-flat', title: t('Mapa plano'), onclick: () => this.setView('flat') }, ...withIcon('map', t('Plano')));
    this.els.btnGlobe = h('button', { testid: 'view-globe', title: t('Globo 3D'), onclick: () => this.setView('globe') }, ...withIcon('world', t('Globo')));

    const upload = () => this.confirmReplaceImage() && fileInput.click();
    this.openProjectDialog = () => this.confirmReplaceProject() && projectInput.click();
    const fileMenu = menuButton(withIcon('file', t('Archivo')), [
      { label: t('Nuevo mapa'), icon: 'file-plus', testid: 'new-project', title: t('Empezar un mapa nuevo'), onSelect: () => void this.newProject() },
      { label: t('Abrir proyecto…'), icon: 'folder-open', hint: 'Ctrl+O', testid: 'open-project', title: t('Abrir proyecto (.json)'), onSelect: () => this.openProjectDialog() },
      { label: t('Guardar proyecto'), icon: 'device-floppy', hint: 'Ctrl+S', testid: 'save-project', title: t('Guardar proyecto (.json)'), onSelect: () => this.saveProject() },
      { label: t('Versiones guardadas…'), icon: 'history', testid: 'versions', title: t('Guardar una copia con nombre del mapa en este navegador, o volver a una'), onSelect: () => void this.openVersions() },
      null,
      { label: t('Subir imagen del mapa…'), icon: 'upload', testid: 'upload-image', title: t('Subir un mapa equirectangular (proporción 2:1)'), onSelect: upload },
      { label: t('Planeta aleatorio'), icon: 'dice-5', testid: 'random-planet', title: t('Generar un planeta aleatorio'), onSelect: () => this.randomPlanet() },
    ], { testid: 'file-menu', title: t('Archivo') });
    const exportMenu = menuButton(withIcon('download', t('Exportar')), [
      { label: t('Imagen del mapa (PNG)'), icon: 'map-down', testid: 'export-map', title: t('Descargar el mapa plano con todas las capas visibles'), onSelect: () => void this.exportMapPng() },
      { label: t('Mapa vectorial (SVG)'), icon: 'file-vector', testid: 'export-svg', title: t('Descargar el mapa plano como SVG, para retocarlo en Inkscape o Illustrator: cada capa en su grupo y los textos como texto'), onSelect: () => this.exportMapSvg() },
      { label: t('Zona del mapa…'), icon: 'crop', testid: 'export-area', title: t('Elegir un rectángulo del mapa plano y descargar solo esa parte, en PNG o SVG'), onSelect: () => this.startAreaExport() },
      { label: t('Imagen del globo (PNG)'), icon: 'world-download', testid: 'export-globe', title: t('Descargar la vista actual del globo'), onSelect: () => this.exportGlobePng() },
      { label: t('Animación GIF…'), icon: 'movie', testid: 'export-gif', title: t('Crear un GIF del planeta girando'), onSelect: () => this.showGifPanel() },
    ], { testid: 'export-menu', title: t('Exportar') });
    const helpButton = h('button', { class: 'icon', testid: 'help', title: t('Ayuda'), 'aria-label': t('Ayuda'), onclick: () => this.openHelp() }, icon('help', 20));

    const topbar = h(
      'header',
      { class: 'topbar' },
      h(
        'div',
        { class: 'topbar-start' },
        h('div', { class: 'brand', title: 'Globe Map Editor' }, icon('world', 22), h('span', { class: 'brand-name' }, 'Globe Map Editor')),
        projectName,
        fileMenu,
        h('button', { class: 'upload', testid: 'upload', onclick: upload, title: t('Subir un mapa equirectangular (proporción 2:1)') }, ...withIcon('upload', t('Subir mapa'))),
        fileInput,
        projectInput,
      ),
      h('div', { class: 'topbar-center' }, this.els.tools, h('div', { class: 'segmented history' }, this.els.undo, this.els.redo)),
      h('div', { class: 'topbar-end' }, exportMenu, this.buildThemeMenu(), this.buildLanguageMenu(), helpButton),
    );

    // Viewport
    const flatView = h('div', { class: 'view', testid: 'flat-view' });
    const globeView = h('div', { class: 'view', testid: 'globe-view', hidden: true });
    this.els.flatView = flatView;
    this.els.globeView = globeView;
    this.els.hint = h('div', { class: 'hint', testid: 'hint', role: 'status' });
    this.els.status = h('div', { class: 'statusbar', testid: 'status', hidden: true });
    const drawerButton = (side: 'left' | 'right', testid: string, name: IconName, label: string) =>
      h('button', { class: 'icon drawer-button', testid, title: label, 'aria-label': label, onclick: () => this.openDrawer(side) }, icon(name, 20));
    const viewport = h(
      'section',
      { class: 'viewport loading', testid: 'viewport' },
      h('div', { class: 'loading-overlay', testid: 'loading' }, t('Cargando…')),
      flatView,
      globeView,
      h(
        'div',
        { class: 'overlay-start' },
        h('div', { class: 'overlay-row' }, h('div', { class: 'segmented view-switch floating' }, this.els.btnFlat, this.els.btnGlobe), drawerButton('left', 'open-layers', 'stack-2', t('Capas'))),
        this.els.toolOptions,
      ),
      h(
        'div',
        { class: 'overlay-end' },
        this.buildCentreControl(),
        h('button', { class: 'icon floating', title: t('Encajar / restablecer vista'), 'aria-label': t('Encajar / restablecer vista'), testid: 'fit-view', onclick: () => this.fitView() }, icon('arrows-maximize', 18)),
        drawerButton('right', 'open-props', 'adjustments-horizontal', t('Propiedades')),
      ),
      h('div', { class: 'overlay-bottom' }, this.tips.element, this.els.hint, this.buildDrawActions(), this.buildAreaBar()),
      this.els.status,
      h('div', { class: 'drop-overlay' }, h('div', {}, icon('upload', 32), h('div', { text: t('Suelta aquí la imagen del mapa o un proyecto .json') }))),
    );
    this.els.viewport = viewport;
    viewport.addEventListener('dragover', (e) => {
      e.preventDefault();
      viewport.classList.add('dragging');
    });
    viewport.addEventListener('dragleave', () => viewport.classList.remove('dragging'));
    viewport.addEventListener('drop', (e) => {
      e.preventDefault();
      viewport.classList.remove('dragging');
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      const isProject = f.name.endsWith('.json');
      if (!(isProject ? this.confirmReplaceProject() : this.confirmReplaceImage())) return;
      this.loadImageFile(f).catch((err: Error) => this.toast(err.message, true));
    });

    // Left: layers
    const closeDrawer = (side: string) =>
      h('button', { class: 'icon drawer-close', testid: `close-${side}`, title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: () => this.openDrawer(null) }, icon('x', 18));
    this.els.layers = h('div', { class: 'layers', testid: 'layers' });
    const search = h('input', { type: 'search', class: 'layer-search', placeholder: t('Buscar por nombre…'), 'aria-label': t('Buscar por nombre'), testid: 'layer-search', spellcheck: false });
    search.addEventListener('input', () => {
      this.layerFilter = search.value;
      this.refreshLayers();
    });
    // Enter selects everything found and shows it; Esc clears the search.
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const ids = this.filteredItems().map((i) => i.id);
        if (!ids.length) return;
        this.editor.setTool('select');
        this.editor.selectMany(ids);
        this.focusSelection();
      } else if (e.key === 'Escape' && search.value) {
        e.stopPropagation();
        search.value = this.layerFilter = '';
        this.refreshLayers();
      }
    });
    this.els.layerSearch = h('div', { class: 'layer-search-box' }, icon('search', 15), search);
    const addLayerMenu = menuButton(
      [icon('plus', 16), h('span', { class: 'btn-label', text: t('Capa') })],
      (['labels', 'routes', 'regions'] as LayerType[]).map((type) => ({ label: LAYER_TYPE_NAMES[type], icon: LAYER_ICONS[type], testid: `add-layer-${type}`, onSelect: () => void this.addLayer(type) })),
      { testid: 'add-layer', title: t('Añadir una capa'), class: 'small' },
    );
    const left = h(
      'aside',
      { class: 'left' },
      h('div', { class: 'aside-head' }, h('h2', { text: t('Capas'), title: t('Las capas de arriba se dibujan encima. Los elementos nuevos van a la capa activa si es del tipo adecuado.') }), addLayerMenu, closeDrawer('left'), this.els.layerSearch),
      this.els.layers,
    );

    // Right: properties of the selection / planet settings, in two tabs
    this.els.props = h('div', { testid: 'props' });
    this.els.measure = h('div', { testid: 'measure' });
    this.els.measureSection = h('section', { class: 'section', testid: 'measure-section' }, h('h3', { text: t('Medir distancias') }), this.els.measure);
    this.els.scale = h('div', { testid: 'scale' });
    this.els.grid = h('div', { testid: 'grid-settings' });
    this.els.globeSettings = h('div', { testid: 'globe-settings' });
    this.els.gif = h('div', { testid: 'gif' });
    this.els.gifPanel = panel(t('Animación GIF'), false, this.els.gif);
    const tab = (id: 'props' | 'planet', label: string, name: IconName) =>
      h('button', { class: 'tab', role: 'tab', testid: `tab-${id}`, 'data-tab': id, onclick: () => this.showTab(id) }, ...withIcon(name, label));
    this.els.tabs = h('div', { class: 'tabs', role: 'tablist' }, tab('props', t('Propiedades'), 'adjustments-horizontal'), tab('planet', t('Planeta'), 'planet'), closeDrawer('right'));
    this.els.propsPane = h('div', { class: 'tab-pane', role: 'tabpanel', 'data-pane': 'props' }, this.els.props, this.els.measureSection);
    this.els.planetPane = h(
      'div',
      { class: 'tab-pane', role: 'tabpanel', 'data-pane': 'planet', hidden: true },
      panel(t('Escala y unidades'), true, this.els.scale),
      panel(t('Cuadrícula'), false, this.els.grid),
      (this.els.decorPanel = panel(t('Título y leyenda'), false, (this.els.decor = h('div', { testid: 'decor-settings' })))),
      panel(t('Globo'), false, this.els.globeSettings),
      this.els.gifPanel,
    );
    const right = h('aside', { class: 'right' }, this.els.tabs, this.els.propsPane, this.els.planetPane);

    const backdrop = h('div', {
      class: 'drawer-backdrop',
      testid: 'drawer-backdrop',
      onclick: () => {
        if (performance.now() - this.drawerOpenedAt > 400) this.openDrawer(null);
      },
    });
    const main = h('main', {}, left, viewport, right, backdrop);
    this.els.left = left;
    this.els.right = right;
    this.els.main = main;
    // Back to the wide layout: no drawers.
    this.compactQuery.addEventListener('change', () => this.openDrawer(null));
    this.root.append(topbar, main, this.buildHelpDialog(), this.buildVersionsDialog());
    this.showTab('props');

    this.flat = new FlatView(flatView, () => this.composite, () => this.project, (ctx, view) => this.editor.drawOverlay(ctx, view));
    this.flat.onShiftChange = () => {
      this.syncCentreControl();
      this.scheduleSave();
    };
    this.editor.attach(this.flat);
    this.flat.setActive(true);
    this.root.dataset.view = 'flat';

    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  private syncWandOptions(): void {
    const wo = this.editor.wandOptions;
    const q = (id: string) => this.root.querySelector<HTMLInputElement>(`[data-testid="${id}"]`);
    q('wand-tolerance')!.value = String(wo.tolerance);
    q('wand-detail')!.value = String(wo.detail);
    q('wand-holes')!.checked = wo.fillHoles;
  }

  private buildDrawActions(): HTMLElement {
    const finish = h('button', { class: 'primary', testid: 'draw-finish', onclick: () => this.editor.finishDrawing() }, ...withIcon('check', t('Terminar')));
    const undo = h('button', { testid: 'draw-undo', title: t('Quitar el último punto'), onclick: () => this.editor.undoPoint() }, ...withIcon('arrow-back-up', t('Último punto')));
    const cancel = h('button', { testid: 'draw-cancel', onclick: () => this.editor.escape() }, ...withIcon('x', t('Cancelar')));
    this.els.drawFinish = finish;
    const bar = h('div', { class: 'draw-actions', testid: 'draw-actions', hidden: true }, finish, undo, cancel);
    this.els.drawActions = bar;
    return bar;
  }

  /** Right panel: the selection's properties or the planet settings. */
  showTab(id: 'props' | 'planet'): void {
    for (const b of this.els.tabs.querySelectorAll<HTMLElement>('[role="tab"]')) {
      const on = b.dataset.tab === id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    }
    this.els.propsPane.hidden = id !== 'props';
    this.els.planetPane.hidden = id !== 'planet';
  }

  /** "Export → Animated GIF…": the GIF section of the planet tab. */
  showGifPanel(): void {
    this.showTab('planet');
    (this.els.gifPanel as HTMLDetailsElement).open = true;
    if (this.compact) this.openDrawer('right');
    requestAnimationFrame(() => this.els.gifPanel.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  private openProjectDialog: () => void = () => undefined;

  // ---------------------------------------------------------------- saved versions

  private buildVersionsDialog(): HTMLElement {
    const dialog = h('dialog', { class: 'help-dialog versions-dialog', testid: 'versions-dialog', 'aria-label': t('Versiones guardadas') });
    const close = h('button', { class: 'icon', testid: 'versions-close', title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: () => dialog.close() }, icon('x', 18));
    const name = h('input', { type: 'text', testid: 'version-name', maxlength: 120, placeholder: t('Nombre, p. ej. «antes de rehacer el sur»'), spellcheck: false });
    const save = h('button', { class: 'primary', testid: 'version-save' }, ...withIcon('device-floppy', t('Guardar versión')));
    const form = h('form', { class: 'version-form' }, name, save);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.saveNamedVersion(name.value);
      name.value = '';
    });
    this.els.versionList = h('div', { class: 'version-list', testid: 'version-list' });
    dialog.append(
      h('div', { class: 'dialog-head' }, h('h2', {}, icon('history', 20), t('Versiones guardadas')), close),
      h(
        'div',
        { class: 'dialog-body' },
        h('p', { class: 'muted small', text: t('Copias del mapa guardadas en este navegador. Volver a una no borra nada: lo que tienes ahora se guarda antes como otra versión.') }),
        h('p', { class: 'muted small', text: t('No son una copia de seguridad: si el navegador borra sus datos, se pierden con el resto. Para eso, Archivo → Guardar proyecto.') }),
        form,
        this.els.versionList,
      ),
    );
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
    this.els.versionsDialog = dialog;
    return dialog;
  }

  async openVersions(): Promise<void> {
    (this.els.versionsDialog as HTMLDialogElement).showModal();
    // Ready to type a name (not on the close button). On touch screens no keyboard pops up.
    if (!touchFirst()) (this.els.versionsDialog.querySelector('[data-testid="version-name"]') as HTMLInputElement).focus();
    await this.refreshVersions();
  }

  private async refreshVersions(): Promise<void> {
    const box = this.els.versionList;
    let list: VersionInfo[];
    try {
      list = await listVersions();
    } catch (err) {
      box.replaceChildren(h('p', { class: 'muted small', text: t('No se pueden leer las versiones guardadas ({0}).', (err as Error).message) }));
      return;
    }
    if (!list.length) {
      box.replaceChildren(h('p', { class: 'muted small', testid: 'versions-empty', text: t('Aún no hay versiones guardadas.') }));
      return;
    }
    const fmt = new Intl.DateTimeFormat(langTag(), { dateStyle: 'medium', timeStyle: 'short' });
    box.replaceChildren(
      ...list.map((v) => {
        const name = h('input', { type: 'text', value: v.name, class: 'version-title', testid: 'version-title', 'aria-label': t('Nombre de la versión'), maxlength: 120, spellcheck: false });
        name.addEventListener('change', () => {
          const n = name.value.trim();
          if (!n) name.value = v.name;
          else void renameVersion(v.id, n).then(() => (v.name = n));
        });
        const restore = h('button', { testid: 'version-restore', title: t('Volver a esta versión'), onclick: () => void this.restoreVersion(v) }, ...withIcon('arrow-back-up', t('Volver')));
        const remove = h('button', { class: 'icon', testid: 'version-delete', title: t('Borrar versión'), 'aria-label': t('Borrar versión'), onclick: () => void this.deleteNamedVersion(v) }, icon('trash', 16));
        return h(
          'div',
          { class: 'version', testid: 'version' },
          h('div', { class: 'version-main' }, name, h('span', { class: 'muted small', text: `${fmt.format(v.savedAt)} · ${v.items === 1 ? t('1 elemento') : t('{0} elementos', v.items)}` })),
          restore,
          remove,
        );
      }),
    );
  }

  private versionData() {
    return { project: this.snapshot(), image: this.baseImageDataUrl, seed: this.seed };
  }

  private totalItems(): number {
    return this.project.layers.reduce((n, l) => n + l.items.length, 0);
  }

  async saveNamedVersion(name: string): Promise<void> {
    const fmt = new Intl.DateTimeFormat(langTag(), { dateStyle: 'medium', timeStyle: 'short' });
    const n = name.trim() || fmt.format(Date.now());
    try {
      await saveVersion(n, this.versionData(), this.totalItems());
      this.toast(t('Versión «{0}» guardada.', n));
    } catch (err) {
      this.toast(t('No se pudo guardar la versión ({0}).', (err as Error).message), true);
    }
    await this.refreshVersions();
  }

  async restoreVersion(v: VersionInfo): Promise<void> {
    try {
      const data = await loadVersion(v);
      // What is on screen now is kept, so going back is never a loss.
      await saveVersion(t('Antes de volver a «{0}»', v.name), this.versionData(), this.totalItems());
      await this.applyProjectFile({ app: 'globe-map-editor', project: parseProject(data.project), image: data.image, seed: data.seed });
      this.scheduleSave(true);
      this.toast(t('Has vuelto a «{0}». Lo anterior está en las versiones guardadas.', v.name));
    } catch (err) {
      this.toast(t('No se pudo abrir la versión ({0}).', (err as Error).message), true);
    }
    await this.refreshVersions();
  }

  async deleteNamedVersion(v: VersionInfo): Promise<void> {
    if (!confirm(t('¿Borrar la versión «{0}»? No se puede deshacer.', v.name))) return;
    await deleteVersion(v.id);
    await this.refreshVersions();
  }

  private buildHelpDialog(): HTMLElement {
    const dialog = h('dialog', { class: 'help-dialog', testid: 'help-dialog', 'aria-label': t('Ayuda') });
    const close = h('button', { class: 'icon', testid: 'help-close', title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: () => dialog.close() }, icon('x', 18));
    dialog.append(h('div', { class: 'dialog-head' }, h('h2', {}, icon('help', 20), t('Ayuda')), close), h('div', { class: 'dialog-body' }, ...helpLines()));
    // A click on the dimmed backdrop (outside the box) closes it.
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
    this.els.helpDialog = dialog;
    return dialog;
  }

  openHelp(): void {
    (this.els.helpDialog as HTMLDialogElement).showModal();
  }

  /** Light, dark or automatic (the system's) colours. The button shows the current choice. */
  private buildThemeMenu(): HTMLElement {
    const ICON: Record<Theme, IconName> = { auto: 'brightness-auto', light: 'sun', dark: 'moon' };
    const LABEL: Record<Theme, string> = { auto: t('Automático'), light: t('Claro'), dark: t('Oscuro') };
    const button = menuButton(
      [icon(ICON[getTheme()], 18)],
      () => THEMES.map((th) => ({ label: LABEL[th], icon: th === getTheme() ? 'check' : undefined, testid: `theme-${th}`, onSelect: () => setTheme(th) })),
      { testid: 'theme', title: t('Tema: claro, oscuro o automático'), class: 'theme' },
    );
    onThemeChange(() => {
      button.querySelector('svg:not(.caret)')?.replaceWith(icon(ICON[getTheme()], 18));
      this.flat.requestRender();
    });
    return button;
  }

  /** Interface language menu. Changing it keeps the work (autosave) and reloads the page. */
  private buildLanguageMenu(): HTMLElement {
    const current = getLang();
    return menuButton(
      [icon('language', 18), h('span', { class: 'lang-code', text: current.toUpperCase() })],
      LANGS.map((l) => ({ label: l.name, icon: l.id === current ? 'check' : undefined, testid: `lang-${l.id}`, onSelect: () => void this.changeLanguage(l.id) })),
      { testid: 'language', title: t('Idioma'), class: 'language' },
    );
  }

  async changeLanguage(lang: Lang): Promise<void> {
    const from = getLang();
    if (lang === from) return;
    // Names still at their default ("Mi mundo", "Rutas"…) follow the language; yours stay.
    this.project.name = translateDefault(this.project.name, from, lang);
    for (const layer of this.project.layers) layer.name = translateDefault(layer.name, from, lang);
    setLang(lang);
    await this.saveNow();
    location.reload();
  }

  /** "Centro" box: longitude at the centre of the flat map (drag the map sideways too). */
  private buildCentreControl(): HTMLElement {
    const input = h('input', { type: 'number', min: -180, max: 180, step: 5, value: '0', class: 'exact', testid: 'centre-lon', title: t('Longitud en el centro del mapa plano') });
    const apply = () => {
      const v = Number(input.value);
      if (input.value === '' || !Number.isFinite(v)) return;
      this.flat.setCentreLon(v);
    };
    input.addEventListener('input', apply);
    input.addEventListener('change', apply);
    const reset = h('button', { class: 'icon', title: t('Restablecer centro (0°)'), testid: 'centre-reset', onclick: () => this.flat.setCentreLon(0) }, icon('restore', 14));
    this.els.centreInput = input;
    this.els.centreControl = h(
      'div',
      { class: 'centre-control floating', title: t('Cambia el meridiano central para dibujar rutas que crucen el borde del mapa. También puedes arrastrar el mapa hacia los lados.') },
      h('span', { class: 'small muted', text: t('Centro') }),
      input,
      h('span', { class: 'small muted', text: '°' }),
      reset,
    );
    return this.els.centreControl;
  }

  private syncCentreControl(): void {
    const input = this.els.centreInput as HTMLInputElement | undefined;
    if (!input || document.activeElement === input) return;
    input.value = String(Math.round(this.flat.centreLon * 10) / 10);
  }

  copySelection(): void {
    const n = this.editor.copySelection();
    if (n) this.notify(n === 1 ? t('Copiado') : t('{0} elementos copiados', n));
    this.refreshProps();
  }

  cutSelection(): void {
    const n = this.editor.cutSelection();
    if (n) this.notify(n === 1 ? t('Cortado') : t('{0} elementos cortados', n));
  }

  paste(): void {
    if (!this.editor.paste()) this.notify(t('No hay nada copiado'));
  }

  duplicateSelection(): void {
    this.editor.duplicateSelection();
  }

  /** Copied look of a name, route or region, to give to others of the same kind. */
  styleClip: ItemStyle | null = null;

  copyStyle(): void {
    const item = this.editor.selectedItems[0];
    if (!item) return;
    this.styleClip = itemStyle(item);
    this.notify(t('Estilo copiado: selecciona otros y pulsa «Pegar estilo»'));
    this.refreshProps();
  }

  /** Gives the copied style to the selected items of its kind. */
  pasteStyle(): void {
    const clip = this.styleClip;
    if (!clip) {
      this.notify(t('No hay ningún estilo copiado'));
      return;
    }
    const n = this.editor.selectedItems.filter((i) => applyStyle(i, clip)).length;
    if (!n) {
      this.notify(t('El estilo copiado es de otro tipo de elemento'));
      return;
    }
    this.commit();
    this.refreshProps();
    this.notify(n === 1 ? t('Estilo pegado') : t('Estilo pegado en {0} elementos', n));
  }

  /** Centres the map or the globe on the selected items (and closes a drawer that hides it). */
  focusSelection(): boolean {
    const box = itemsBounds(this.editor.selectedItems);
    if (!box) return false;
    if (this.compact) this.openDrawer(null);
    this.activeView().focus(box);
    return true;
  }

  private fitView(): void {
    if (this.view === 'globe') this.globe?.resetView();
    else this.flat.fit();
  }

  /** True if there is work that loading something else would throw away. */
  hasEdits(): boolean {
    return this.project.layers.some((l) => l.items.length > 0) || this.history.canUndo;
  }

  /** Asks before replacing an uploaded map image (cannot be undone). */
  confirmReplaceImage(): boolean {
    if (!this.baseImageDataUrl) return true;
    return confirm(t('Se sustituirá la imagen de tu mapa por otra. Esto no se puede deshacer (los nombres, rutas y regiones se mantienen). ¿Continuar?'));
  }

  /** Asks before opening a project over the current work. */
  confirmReplaceProject(): boolean {
    if (!this.baseImageDataUrl && !this.hasEdits()) return true;
    return confirm(t('Abrir un proyecto reemplazará el mapa y todas las ediciones actuales. Guárdalos antes con «Archivo → Guardar proyecto» si los quieres conservar. ¿Continuar?'));
  }

  randomPlanet(): void {
    if (!this.confirmReplaceImage()) return;
    const seed = Math.floor(Math.random() * 1e6);
    this.generatePlanet(seed);
    this.toast(t('Planeta aleatorio generado (semilla {0}).', seed));
  }

  private onKey(e: KeyboardEvent): void {
    // The help dialog is open: its keys (Esc, Tab) are its own.
    if (document.querySelector('dialog[open]')) return;
    const target = e.target as HTMLElement;
    // A colour box, tick box or slider with focus (e.g. after picking a colour) is not typing.
    const keyless = target instanceof HTMLInputElement && ['color', 'checkbox', 'radio', 'range', 'button'].includes(target.type);
    const typing = target && !keyless && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      this.saveProject();
      return;
    }
    if (mod && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      this.openProjectDialog();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y' && !typing) {
      e.preventDefault();
      this.redo();
      return;
    }
    if (typing) {
      if (e.key === 'Escape') target.blur();
      return;
    }
    // Ctrl+Alt+C / V: the style (e.code: Alt changes e.key on a Mac).
    if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyC' || e.code === 'KeyV')) {
      e.preventDefault();
      if (e.code === 'KeyC') this.copyStyle();
      else this.pasteStyle();
      return;
    }
    if (mod && !e.altKey && !e.shiftKey) {
      const key = e.key.toLowerCase();
      const run: Record<string, () => void> = {
        c: () => this.copySelection(),
        x: () => this.cutSelection(),
        v: () => this.paste(),
        d: () => this.duplicateSelection(),
        a: () => this.editor.selectAll(),
      };
      if (run[key]) {
        e.preventDefault();
        if (this.editor.tool !== 'select' && key !== 'c') this.editor.setTool('select');
        run[key]();
        return;
      }
    }
    if (mod || e.altKey) return;
    if (e.key.toLowerCase() === 'f' && this.focusSelection()) return;
    const tool = TOOLS.find((t) => t.key === e.key.toLowerCase());
    if (tool) {
      this.editor.setTool(tool.id);
      return;
    }
    switch (e.key) {
      case 'Escape':
        this.editor.escape();
        break;
      case 'Enter':
        // Also when a toolbar button has focus: don't let Enter "click" it as well.
        if (this.editor.drawing.length) {
          e.preventDefault();
          this.editor.finishDrawing();
        }
        break;
      case 'Delete':
      case 'Backspace':
        if (this.editor.deleteSelected()) e.preventDefault();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        // Sliders, radio buttons and menus use the arrows themselves.
        if (this.editor.drawing.length || e.defaultPrevented || (target instanceof HTMLInputElement && (target.type === 'range' || target.type === 'radio'))) break;
        if (target.closest?.('[role="menu"]')) break;
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if (this.editor.nudge(this.activeView(), dx, dy)) e.preventDefault();
        break;
      }
    }
  }

  // ---------------------------------------------------------------- refresh

  refreshAll(): void {
    (this.els.projectName as HTMLInputElement).value = this.project.name;
    this.refreshToolbar();
    this.refreshLayers();
    this.refreshProps();
    this.refreshMeasure();
    this.refreshScale();
    this.refreshGrid();
    this.refreshDecorations();
    this.refreshGlobeSettings();
    this.refreshGif();
    this.redrawOverlay();
  }

  refreshToolbar(): void {
    for (const b of this.els.tools.querySelectorAll('button')) b.classList.toggle('active', b.dataset.tool === this.editor.tool);
    const tool = this.editor.tool;
    this.els.labelOptions.hidden = tool !== 'label';
    this.els.wandOptions.hidden = tool !== 'wand';
    this.els.snapOptions.hidden = tool !== 'route' && tool !== 'region';
    this.els.toolOptions.hidden = tool === 'select' || tool === 'measure' || tool === 'area';
    this.refreshAreaBar();
    (this.els.undo as HTMLButtonElement).disabled = !this.history.canUndo;
    (this.els.redo as HTMLButtonElement).disabled = !this.history.canRedo;
    this.els.btnFlat.classList.toggle('active', this.view === 'flat');
    this.els.btnGlobe.classList.toggle('active', this.view === 'globe');
    const hint = (touchFirst() || this.editor.coarse ? TOUCH_HINTS : HINTS)[this.editor.tool];
    if (this.els.hint.textContent !== hint) {
      this.els.hint.textContent = hint;
      // The hint shows for a few seconds after choosing a tool, then gets out of the way.
      this.els.hint.classList.remove('faded');
      clearTimeout(this.hintTimer);
      this.hintTimer = window.setTimeout(() => this.els.hint.classList.add('faded'), this.compact ? 5000 : 8000);
    }
    this.els.viewport.dataset.tool = tool;
    this.refreshPropsPane();
  }

  refreshLayers(): void {
    const box = this.els.layers;
    box.replaceChildren();
    const layers = [...this.project.layers].reverse();
    const selected = this.editor.selectedIds;
    const query = searchKey(this.layerFilter);
    const matches = (item: Item) => !query || searchKey(itemName(item)).includes(query);
    // The search box only once there is something to look for.
    this.els.layerSearch.hidden = !query && this.project.layers.every((l) => l.items.length < 2);
    if (query && !this.filteredItems().length) box.append(h('p', { class: 'muted small search-none', testid: 'search-none', text: t('Ningún elemento se llama así.') }));
    for (const layer of layers) {
      // Searching: only the layers with something found.
      if (query && !layer.items.some(matches)) continue;
      const visible = h('input', { type: 'checkbox', checked: layer.visible, title: t('Mostrar u ocultar la capa'), 'aria-label': t('Mostrar u ocultar la capa'), testid: 'layer-visible' });
      visible.addEventListener('click', (e) => e.stopPropagation());
      visible.addEventListener('change', () => {
        layer.visible = visible.checked;
        this.commit();
      });
      const name = h('input', { type: 'text', value: layer.name, testid: 'layer-name', title: t('Clic para cambiar el nombre de la capa'), spellcheck: false });
      name.addEventListener('change', () => {
        layer.name = name.value.trim() || LAYER_TYPE_NAMES[layer.type];
        name.value = layer.name;
        this.commit();
      });
      name.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') name.blur();
        if (e.key === 'Escape') {
          name.value = layer.name;
          name.blur();
        }
      });
      const opacity = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: String(layer.opacity), title: t('Opacidad'), testid: 'layer-opacity' });
      opacity.addEventListener('input', () => {
        layer.opacity = Number(opacity.value);
        this.changed();
      });
      opacity.addEventListener('change', () => this.commit());
      const opacityBox = h('input', { type: 'number', class: 'exact', min: 0, max: 100, step: 5, value: String(Math.round(layer.opacity * 100)), title: t('Opacidad (%)'), testid: 'layer-opacity-value' });
      opacityBox.addEventListener('click', (e) => e.stopPropagation());
      opacity.addEventListener('input', () => (opacityBox.value = String(Math.round(Number(opacity.value) * 100))));
      const fromBox = (commit: boolean) => {
        const v = Number(opacityBox.value);
        if (opacityBox.value === '' || !Number.isFinite(v)) return;
        layer.opacity = Math.min(1, Math.max(0, v / 100));
        opacity.value = String(layer.opacity);
        if (commit) this.commit();
        else this.changed();
      };
      opacityBox.addEventListener('input', () => fromBox(false));
      opacityBox.addEventListener('change', () => fromBox(true));
      const stop = (fn: () => void) => (e: Event) => {
        e.stopPropagation();
        fn();
      };
      const active = layer.id === this.activeLayerId;
      const head = h(
        'div',
        { class: 'layer-head', onclick: () => this.setActiveLayer(layer.id) },
        visible,
        icon(LAYER_ICONS[layer.type], 15),
        name,
        layer.locked ? h('span', { class: 'layer-locked', title: t('Capa bloqueada'), testid: 'layer-locked' }, icon('lock', 13)) : '',
        h('span', { class: 'layer-type', title: `${LAYER_TYPE_NAMES[layer.type]} · ${layer.items.length}`, text: String(layer.items.length) }),
        h(
          'div',
          { class: 'layer-actions' },
          h('button', { class: 'icon ghost', title: t('Subir capa'), 'aria-label': t('Subir capa'), testid: 'layer-up', onclick: stop(() => moveLayer(this.project, layer.id, 1) && this.commit()) }, icon('arrow-up', 14)),
          h('button', { class: 'icon ghost', title: t('Bajar capa'), 'aria-label': t('Bajar capa'), testid: 'layer-down', onclick: stop(() => moveLayer(this.project, layer.id, -1) && this.commit()) }, icon('arrow-down', 14)),
          h('button', {
            class: 'icon ghost danger',
            title: t('Eliminar capa'),
            'aria-label': t('Eliminar capa'),
            testid: 'layer-delete',
            onclick: stop(() => {
              if (layer.items.length && !confirm(t('¿Eliminar la capa «{0}» y sus {1} elementos?', layer.name, layer.items.length))) return;
              removeLayer(this.project, layer.id);
              if (this.editor.selectedId && !findItem(this.project, this.editor.selectedId)) this.editor.select(null);
              if (this.activeLayerId === layer.id) this.activeLayerId = this.project.layers[this.project.layers.length - 1]?.id ?? null;
              this.commit();
              this.refreshProps();
            }),
          }, icon('trash', 14)),
        ),
      );
      const lock = h('button', {
        class: `icon ghost lock${layer.locked ? ' active' : ''}`,
        title: layer.locked ? t('Desbloquear capa') : t('Bloquear capa: sus elementos no se seleccionan ni se mueven en el mapa'),
        'aria-label': layer.locked ? t('Desbloquear capa') : t('Bloquear capa'),
        'aria-pressed': String(layer.locked),
        testid: 'layer-lock',
        onclick: stop(() => {
          layer.locked = !layer.locked;
          // Its items leave the selection (they can still be picked in the list).
          if (layer.locked) {
            const keep = this.editor.selectedIds.filter((id) => !layer.items.some((i) => i.id === id));
            if (keep.length !== this.editor.selectedIds.length) this.editor.selectMany(keep);
          }
          this.commit();
        }),
      }, icon(layer.locked ? 'lock' : 'lock-open', 14));
      // Opacity only for the active layer: one set of controls instead of one per layer.
      const opts = h(
        'div',
        { class: 'layer-opts', hidden: !active },
        h('span', { class: 'muted small', text: t('Opacidad') }),
        opacity,
        opacityBox,
        h('span', { class: 'muted small pct', text: '%' }),
        h('button', {
          class: `icon ghost reset${layer.opacity === 1 ? ' is-default' : ''}`,
          title: t('Restablecer opacidad (100 %)'),
          testid: 'layer-opacity-reset',
          onclick: stop(() => {
            layer.opacity = 1;
            this.commit();
          }),
        }, icon('restore', 14)),
        lock,
      );
      const items = h('ul', { class: 'items' });
      for (const item of [...layer.items].reverse()) {
        if (!matches(item)) continue;
        items.append(
          h('li', {
            class: selected.includes(item.id) ? 'selected' : '',
            testid: 'layer-item',
            title: t('Doble clic: verlo en el mapa'),
            onclick: (e: MouseEvent) => {
              this.editor.setTool('select');
              if (e.shiftKey || e.ctrlKey || e.metaKey || this.editor.additive) this.editor.toggleSelect(item.id);
              else this.editor.select(item.id);
            },
            ondblclick: () => {
              this.editor.select(item.id);
              this.focusSelection();
            },
          }, icon(ITEM_ICONS[item.kind], 13), itemName(item) || t('(sin nombre)')),
        );
      }
      box.append(
        h(
          'div',
          { class: `layer${active ? ' active' : ''}${layer.visible ? '' : ' hidden-layer'}`, testid: 'layer', 'data-layer-id': layer.id, 'data-layer-type': layer.type },
          head,
          opts,
          layer.items.length ? items : null,
        ),
      );
    }
  }

  /** Items whose name contains the layer search text (all of them without one). */
  private filteredItems(): Item[] {
    const query = searchKey(this.layerFilter);
    return this.project.layers.flatMap((l) => l.items).filter((i) => !query || searchKey(itemName(i)).includes(query));
  }

  private itemFormCommit = () => this.commit();

  refreshProps(): void {
    const box = this.els.props;
    box.replaceChildren();
    const found = this.editor.selectedId ? findItem(this.project, this.editor.selectedId) : null;
    this.refreshPropsPane();
    if (!found) {
      const clip = this.editor.clipboard;
      box.append(
        h(
          'div',
          { class: 'empty', testid: 'props-empty' },
          icon('click', 28),
          h('p', { class: 'empty-title', text: t('Nada seleccionado') }),
          h('p', { class: 'muted', text: t('Haz clic en un nombre, una ruta o una región del mapa, o en la lista de capas, para editarlo.') }),
          h('p', { class: 'muted', text: t('Para crear, elige Nombre, Ruta, Región o Varita en la barra superior.') }),
          h('p', { class: 'muted', text: t('Mayús+clic o Mayús+arrastrar selecciona varios.') }),
          clip ? h('button', { testid: 'paste', onclick: () => this.paste() }, ...withIcon('clipboard', clip.items.length === 1 ? t('Pegar') : t('Pegar ({0})', clip.items.length))) : '',
        ),
      );
      return;
    }
    if (this.editor.selectedIds.length > 1) {
      box.append(this.multiForm());
      return;
    }
    const { item, layer } = found;
    const live = () => this.changed();
    box.append(h('div', { class: 'props-title' }, icon(ITEM_ICONS[item.kind], 16), h('span', { text: KIND_NAMES[item.kind] }), h('button', { class: 'icon ghost', title: t('Deseleccionar'), 'aria-label': t('Deseleccionar'), testid: 'deselect', onclick: () => this.editor.select(null) }, icon('x', 16))));
    if (item.kind === 'label') box.append(this.labelForm(item, live));
    else if (item.kind === 'route') box.append(this.routeForm(item, live));
    else box.append(this.regionForm(item, live, /contin/i.test(layer.name)));
    this.els.itemInfo = h('div', { class: 'info', testid: 'item-info' });
    box.append(this.els.itemInfo);
    this.refreshInfo();

    const compatible = this.project.layers.filter((l) => KIND_FOR_LAYER[l.type] === item.kind);
    const move = h('select', { testid: 'item-layer' });
    compatible.forEach((l) => move.append(h('option', { value: l.id, text: l.name })));
    move.value = layer.id;
    move.addEventListener('change', () => {
      moveItemToLayer(this.project, item.id, move.value);
      this.activeLayerId = move.value;
      this.commit();
    });
    box.append(
      h('div', { class: 'field field-select' }, h('label', { text: t('Capa') }), move),
      this.selectionActions(),
    );
    if (layer.locked) box.firstElementChild!.after(h('p', { class: 'note small', testid: 'locked-note' }, icon('lock', 13), ' ', t('Su capa está bloqueada: se edita aquí, pero no se puede mover en el mapa.')));
  }

  /** Duplicate, copy, delete and "select several" (taps add to the selection on touch). */
  private selectionActions(): HTMLElement {
    const multi = h('button', {
      class: `icon${this.editor.additive ? ' active' : ''}`,
      title: t('Seleccionar varios: cada toque añade o quita un elemento, y arrastrar en un hueco dibuja un rectángulo (con ratón, Mayús)'),
      'aria-label': t('Seleccionar varios'),
      'aria-pressed': String(this.editor.additive),
      testid: 'multi-select',
      onclick: () => {
        this.editor.additive = !this.editor.additive;
        this.refreshProps();
      },
    }, icon('select-all', 16));
    return h(
      'div',
      { class: 'row actions-row' },
      h('button', { testid: 'duplicate-item', title: t('Duplicar (Ctrl+D)'), onclick: () => this.duplicateSelection() }, ...withIcon('copy-plus', t('Duplicar'))),
      h('button', { class: 'icon', testid: 'copy-item', title: t('Copiar (Ctrl+C)'), 'aria-label': t('Copiar'), onclick: () => this.copySelection() }, icon('copy', 16)),
      h('button', { class: 'icon', testid: 'focus-item', title: t('Verlo en el mapa (F)'), 'aria-label': t('Verlo en el mapa'), onclick: () => this.focusSelection() }, icon('focus-centered', 16)),
      this.editor.selectedIds.length === 1
        ? h('button', { class: 'icon', testid: 'copy-style', title: t('Copiar estilo (Ctrl+Alt+C): colores, tamaños, fuente, símbolo y línea, para dárselos a otros'), 'aria-label': t('Copiar estilo'), onclick: () => this.copyStyle() }, icon('brush', 16))
        : '',
      this.styleClip && this.editor.selectedItems.some((i) => i.kind === this.styleClip!.kind)
        ? h('button', { class: 'icon', testid: 'paste-style', title: t('Pegar estilo (Ctrl+Alt+V)'), 'aria-label': t('Pegar estilo'), onclick: () => this.pasteStyle() }, icon('paint', 16))
        : '',
      multi,
      h('button', { class: 'danger', testid: 'delete-item', onclick: () => this.editor.deleteSelected() }, ...withIcon('trash', t('Eliminar'))),
    );
  }

  /** Several items selected: what they share (colour, layer) and the actions. */
  private multiForm(): HTMLElement {
    const items = this.editor.selectedItems;
    const box = h('div', { class: 'multi', testid: 'multi-props' });
    box.append(
      h(
        'div',
        { class: 'props-title' },
        icon('select-all', 16),
        h('span', { text: t('{0} elementos', items.length) }),
        h('button', { class: 'icon ghost', title: t('Deseleccionar'), 'aria-label': t('Deseleccionar'), testid: 'deselect', onclick: () => this.editor.select(null) }, icon('x', 16)),
      ),
      h('ul', { class: 'items multi-list' }, ...items.map((i) => h('li', { testid: 'multi-item' }, icon(ITEM_ICONS[i.kind], 13), itemName(i) || t('(sin nombre)')))),
    );
    // One colour for all: a name's text, a route's line, a region's fill and border.
    const first = items[0];
    const current = first.kind === 'region' ? first.fill : first.color;
    const color = h('input', { type: 'color', value: current, testid: 'multi-color' });
    const paint = (commit: boolean) => {
      for (const i of items) {
        if (i.kind === 'region') {
          i.fill = color.value;
          i.stroke = color.value;
        } else i.color = color.value;
      }
      if (commit) this.commit();
      else this.changed();
    };
    color.addEventListener('input', () => paint(false));
    color.addEventListener('change', () => paint(true));
    box.append(h('div', { class: 'field' }, h('label', { text: t('Color de todos') }), color));
    // The same kind: they can go to another layer together.
    if (items.every((i) => i.kind === first.kind)) {
      const compatible = this.project.layers.filter((l) => KIND_FOR_LAYER[l.type] === first.kind);
      if (compatible.length > 1) {
        const move = h('select', { testid: 'multi-layer' });
        move.append(h('option', { value: '', text: t('Mover a…') }));
        compatible.forEach((l) => move.append(h('option', { value: l.id, text: l.name })));
        move.addEventListener('change', () => {
          if (!move.value) return;
          for (const i of items) moveItemToLayer(this.project, i.id, move.value);
          this.activeLayerId = move.value;
          this.commit();
        });
        box.append(h('div', { class: 'field field-select' }, h('label', { text: t('Capa') }), move));
      }
    }
    box.append(this.selectionActions(), h('p', { class: 'muted small', text: t('Arrastra cualquiera de ellos en el mapa para moverlos juntos.') }));
    return box;
  }

  /** The measuring section shows while measuring; the "nothing selected" note only when there is nothing else. */
  private refreshPropsPane(): void {
    const measuring = this.editor.tool === 'measure' || this.editor.measure.length > 0;
    if (this.els.measureSection) this.els.measureSection.hidden = !measuring;
    const empty = this.els.props?.querySelector<HTMLElement>('[data-testid="props-empty"]');
    if (empty) empty.hidden = measuring;
  }

  /**
   * Font menu: basic fonts, a selection of Google Fonts and "another Google font…" where any
   * family name can be typed. Google fonts are downloaded before they are applied.
   */
  private fontControl(value: string, set: (value: unknown, commit: boolean) => void, testid = 'label-font'): CustomControl {
    const OTHER = '__other__';
    const select = h('select', { testid });
    const basic = h('optgroup', { label: t('Básicas (sin descarga)') });
    for (const f of BASIC_FONTS) basic.append(h('option', { value: f.value, text: f.name }));
    select.append(basic);
    for (const g of GOOGLE_FONT_GROUPS) {
      const group = h('optgroup', { label: t('Google · {0}', g.name) });
      for (const fam of g.families) group.append(h('option', { value: googleFontValue(fam), text: fam }));
      select.append(group);
    }
    const custom = h('optgroup', { label: t('Google · Otras') });
    custom.append(h('option', { value: OTHER, text: t('Otra de Google Fonts…') }));
    select.append(custom);
    const status = h('div', { class: 'muted small font-status', testid: 'font-status' });
    const nameInput = h('input', { type: 'text', placeholder: t('Nombre exacto, p. ej. Lobster'), testid: 'font-other-name', spellcheck: false, maxLength: 60 });
    const useBtn = h('button', { type: 'button', testid: 'font-other-use' }, t('Usar'));
    const other = h('div', { class: 'row font-other', hidden: true }, nameInput, useBtn);
    let current = value;
    /** Makes sure the menu has an entry for the current value (e.g. a typed Google font). */
    const show = (v: string) => {
      current = v;
      if (![...select.options].some((o) => o.value === v)) {
        const fam = googleFamily(v);
        custom.insertBefore(h('option', { value: v, text: fam ?? v }), custom.lastElementChild);
      }
      select.value = v;
      other.hidden = true;
    };
    const choose = async (v: string) => {
      const fam = googleFamily(v);
      if (!fam) {
        show(v);
        status.textContent = '';
        set(v, true);
        return;
      }
      status.textContent = t('Descargando «{0}» de Google Fonts…', fam);
      const ok = await loadGoogleFont(fam);
      if (!ok) {
        status.textContent = t('No se pudo cargar «{0}». Revisa el nombre (como aparece en fonts.google.com) o la conexión.', fam);
        select.value = current;
        return;
      }
      status.textContent = t('«{0}» viene de Google Fonts; se guarda para usarla sin conexión.', fam);
      show(v);
      set(v, true);
      this.renderCompositeNow();
    };
    select.addEventListener('change', () => {
      if (select.value === OTHER) {
        other.hidden = false;
        select.value = current;
        nameInput.focus();
        return;
      }
      void choose(select.value);
    });
    const useTyped = () => {
      const fam = cleanFamily(nameInput.value);
      if (!fam) {
        status.textContent = t('Escribe solo letras, números y espacios, como en fonts.google.com.');
        return;
      }
      void choose(googleFontValue(fam));
    };
    useBtn.addEventListener('click', useTyped);
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') useTyped();
      if (e.key === 'Escape') other.hidden = true;
    });
    show(value);
    const fam = googleFamily(value);
    if (fam) status.textContent = t('«{0}» viene de Google Fonts.', fam);
    return { element: h('div', { class: 'font-control' }, select, other, status), update: (v) => {
      show(String(v));
      status.textContent = '';
    } };
  }

  /**
   * Symbol menu, grouped by theme. Each option shows its icon (browsers with customizable
   * <select>); elsewhere it is a normal menu with the names.
   */
  private markerControl(value: Marker, set: (value: unknown, commit: boolean) => void): CustomControl {
    const select = h('select', { testid: 'label-marker', class: 'marker-select', title: t('Símbolo junto al nombre') });
    // Shows the chosen option's icon and name in the closed menu.
    const button = document.createElement('button');
    button.append(document.createElement('selectedcontent'));
    select.append(button);
    for (const g of MARKER_GROUPS) {
      const group = h('optgroup', { label: g.name });
      for (const m of g.items) {
        const opt = h('option', { value: m.id });
        const tpl = document.createElement('template');
        tpl.innerHTML = markerSvg(m.id);
        const svg = tpl.content.firstElementChild as SVGSVGElement;
        svg.setAttribute('class', 'marker-icon');
        svg.setAttribute('aria-hidden', 'true');
        opt.append(svg, h('span', { text: m.name }));
        group.append(opt);
      }
      select.append(group);
    }
    select.value = value;
    select.addEventListener('change', () => set(select.value, true));
    return { element: select, update: (v) => (select.value = String(v)) };
  }

  private labelForm(item: LabelItem, live: () => void): HTMLElement {
    const fields: FieldDef<LabelItem>[] = [
      { key: 'text', label: t('Texto'), type: 'text', testid: 'label-text' },
      { key: 'font', label: t('Fuente'), type: 'custom', custom: (value, set) => this.fontControl(String(value), set) },
      { key: 'size', label: t('Tamaño'), type: 'range', min: 6, max: 140, step: 1, testid: 'label-size' },
      { key: 'color', label: t('Color'), type: 'color', testid: 'label-color' },
      { key: 'halo', label: t('Contorno'), type: 'color' },
      { key: 'spacing', label: t('Espaciado'), type: 'range', min: 0, max: 40, step: 1 },
      { key: 'rotation', label: t('Rotación'), type: 'range', min: -90, max: 90, step: 1, unit: '°' },
      { key: 'curve', label: t('Curva'), type: 'range', min: -100, max: 100, step: 1, unit: '%', testid: 'label-curve', title: t('Doblar el nombre en arco: positivo hacia arriba, negativo hacia abajo') },
      { key: 'marker', label: t('Símbolo'), type: 'custom', custom: (value, set) => this.markerControl(value as Marker, set) },
      { key: 'bold', label: t('Negrita'), type: 'checkbox' },
      { key: 'italic', label: t('Cursiva'), type: 'checkbox' },
      { key: 'uppercase', label: t('Mayúsculas'), type: 'checkbox' },
    ];
    const wrap = h('div');
    const presets = h('div', { class: 'presets' });
    for (const [id, p] of Object.entries(LABEL_PRESETS)) {
      presets.append(
        h('button', {
          class: 'small',
          onclick: () => {
            Object.assign(item, p.props, { preset: id as LabelPreset });
            this.commit();
            this.refreshProps();
          },
        }, p.name),
      );
    }
    const { text: _text, ...defaults } = newLabel(0, 0, '', item.preset);
    wrap.append(buildForm(item, fields, live, this.itemFormCommit, { defaults, id: 'label' }), h('div', { class: 'row muted small', text: t('Estilos rápidos:') }), presets);
    return wrap;
  }

  private routeForm(item: RouteItem, live: () => void): HTMLElement {
    const fields: FieldDef<RouteItem>[] = [
      { key: 'name', label: t('Nombre'), type: 'text', testid: 'route-name' },
      { key: 'color', label: t('Color'), type: 'color' },
      { key: 'width', label: t('Grosor'), type: 'range', min: 1, max: 14, step: 0.5 },
      { key: 'dash', label: t('Trazo'), type: 'select', options: [['solid', t('Continuo')], ['dashed', t('Discontinuo')], ['dotted', t('Punteado')]] },
      { key: 'smooth', label: t('Curvas suaves'), type: 'checkbox', testid: 'route-smooth' },
      { key: 'arrow', label: t('Flecha al final'), type: 'checkbox' },
      { key: 'showName', label: t('Mostrar nombre'), type: 'checkbox' },
      { key: 'nameAlong', label: t('Texto siguiendo la ruta'), type: 'checkbox', testid: 'route-name-along', title: t('El nombre se curva con la línea, como el de un río') },
      { key: 'showDistance', label: t('Mostrar distancia'), type: 'checkbox', testid: 'route-show-distance' },
      { key: 'showDuration', label: t('Mostrar duración'), type: 'checkbox', testid: 'route-show-duration' },
      { key: 'mode', label: t('Medio'), type: 'select', options: TRAVEL_MODES.map((m) => [m.id, m.name]), testid: 'route-mode' },
      { key: 'kmPerDay', label: t('Velocidad (km/día)'), type: 'number', min: 0.1, step: 1, testid: 'route-speed' },
    ];
    return buildForm(
      item,
      fields,
      (key, value) => {
        if (key === 'mode') {
          const mode = TRAVEL_MODES.find((m) => m.id === value);
          if (mode && mode.id !== 'custom') item.kmPerDay = mode.kmPerDay;
        }
        if (key === 'kmPerDay') item.mode = 'custom';
        live();
      },
      (key) => {
        this.commit();
        if (key === 'mode' || key === 'kmPerDay') this.refreshProps();
      },
      { defaults: () => newRoute([]), id: 'route' },
    );
  }

  private regionForm(item: RegionItem, live: () => void, continent: boolean): HTMLElement {
    const fields: FieldDef<RegionItem>[] = [
      { key: 'name', label: t('Nombre'), type: 'text', testid: 'region-name' },
      { key: 'showName', label: t('Mostrar nombre'), type: 'checkbox' },
      { key: 'showArea', label: t('Mostrar superficie'), type: 'checkbox', testid: 'region-show-area' },
      { key: 'fill', label: t('Relleno'), type: 'color' },
      { key: 'fillOpacity', label: t('Opacidad relleno'), type: 'range', min: 0, max: 1, step: 0.05, testid: 'region-fill-opacity', title: t('Opacidad del relleno: 0 = transparente, 1 = opaco') },
      { key: 'stroke', label: t('Borde'), type: 'color' },
      { key: 'strokeWidth', label: t('Grosor borde'), type: 'range', min: 0, max: 14, step: 0.5 },
      { key: 'dash', label: t('Trazo'), type: 'select', options: [['solid', t('Continuo')], ['dashed', t('Discontinuo')], ['dotted', t('Punteado')]] },
      { key: 'smooth', label: t('Bordes suaves'), type: 'checkbox' },
      { key: 'font', label: t('Fuente'), type: 'custom', custom: (value, set) => this.fontControl(String(value), set) },
      { key: 'labelSize', label: t('Tamaño texto'), type: 'range', min: 8, max: 120, step: 1 },
      { key: 'labelColor', label: t('Color texto'), type: 'color' },
    ];
    // The name is dragged on the map; this puts it back in the middle of the region.
    const centre = h('button', {
      testid: 'region-name-centre',
      title: t('Volver a poner el nombre en el centro de la región'),
      onclick: () => {
        if (!item.labelOffset) return;
        delete item.labelOffset;
        this.commit();
      },
    }, t('Centrar nombre'));
    return h(
      'div',
      {},
      buildForm(item, fields, live, this.itemFormCommit, { defaults: () => newRegion([], '', continent), id: 'region' }),
      h('div', { class: 'row muted small' }, h('span', { text: t('Arrastra el nombre en el mapa para moverlo.') }), centre),
    );
  }

  /** Live numbers (distance, duration, area) of the selected item. */
  refreshInfo(): void {
    const box = this.els.itemInfo;
    const item = this.editor.selected;
    if (!box || !item || !box.isConnected) return;
    const R = this.project.settings.radiusKm;
    const unit = resolveUnit(this.project.settings);
    const lines: string[] = [];
    if (item.kind === 'label') {
      const ll = uvToLatLon(item);
      lines.push(t('Posición: {0}°, {1}°', formatNumber(ll.lat, 2), formatNumber(ll.lon, 2)));
    } else if (item.kind === 'route') {
      const km = pathLength(item.points, item.smooth, R);
      lines.push(t('Distancia: {0}', formatDistance(km, unit)));
      lines.push(t('Duración: {0}', formatDuration(travelDays(km, item.kmPerDay))));
      lines.push(t('Puntos: {0}', item.points.length));
    } else {
      lines.push(t('Superficie: {0}', formatArea(polygonArea(item.points, R, item.smooth), unit)));
      lines.push(t('Perímetro: {0}', formatDistance(pathLength(item.points, item.smooth, R, true), unit)));
      lines.push(t('Vértices: {0}', item.points.length));
    }
    box.replaceChildren(...lines.map((l) => h('div', { text: l })));
  }

  refreshMeasure(): void {
    const box = this.els.measure;
    box.replaceChildren();
    const info = this.editor.measureInfo();
    if (!info) {
      box.append(h('p', { class: 'muted', text: t('Haz clic en dos o más puntos del mapa o del globo para medir la distancia entre ellos.') }));
      return;
    }
    const unit = resolveUnit(this.project.settings);
    const target = h('input', { type: 'number', min: 0, step: 'any', value: formatNumber(info.pathKm / unit.km, 2).replace(/\./g, '').replace(',', '.'), testid: 'calibrate-value' });
    box.append(
      h('div', { class: 'info', testid: 'measure-result', text: info.text }),
      h('div', { class: 'small muted', text: t('Calibrar la escala: este recorrido mide en realidad…') }),
      h(
        'div',
        { class: 'row' },
        target,
        h('span', { text: unit.name }),
        h('button', {
          testid: 'calibrate',
          onclick: () => {
            const desired = Number(target.value) * unit.km;
            if (!(desired > 0) || !(info.pathKm > 0)) return;
            this.project.settings.radiusKm *= desired / info.pathKm;
            this.commit();
            this.refreshScale();
            this.refreshMeasure();
            this.refreshProps();
            this.toast(t('Escala calibrada: radio del planeta {0}.', formatDistance(this.project.settings.radiusKm, unit)));
          },
        }, t('Aplicar')),
      ),
      h(
        'div',
        { class: 'row' },
        h('button', {
          testid: 'measure-to-route',
          onclick: () => {
            const route = newRoute(this.editor.measure, t('Ruta medida'));
            route.smooth = false;
            this.editor.measure = [];
            const layer = this.project.layers.find((l) => l.id === this.activeLayerId && l.type === 'routes') ?? null;
            const dest = addItem(this.project, route, layer?.id);
            this.activeLayerId = dest.id;
            this.editor.setTool('select');
            this.editor.select(route.id);
            this.commit();
            this.refreshMeasure();
          },
        }, t('Convertir en ruta')),
        h('button', {
          testid: 'measure-clear',
          onclick: () => {
            this.editor.measure = [];
            this.refreshMeasure();
            this.redrawOverlay();
          },
        }, t('Borrar')),
      ),
    );
  }

  refreshScale(): void {
    const box = this.els.scale;
    box.replaceChildren();
    const s = this.project.settings;
    const unitFields: FieldDef<typeof s>[] = [
      { key: 'radiusKm', label: t('Radio (km)'), type: 'number', min: 1, step: 'any', testid: 'radius' },
      { key: 'unit', label: t('Unidad'), type: 'select', options: [['km', t('Kilómetros')], ['mi', t('Millas')], ['leguas', t('Leguas')], ['custom', t('Personalizada')]], testid: 'unit' },
    ];
    if (s.unit === 'custom') {
      unitFields.push({ key: 'customUnitName', label: t('Nombre unidad'), type: 'text', testid: 'custom-unit-name' });
      unitFields.push({ key: 'customUnitKm', label: t('km por unidad'), type: 'number', min: 0.0001, step: 'any', testid: 'custom-unit-km' });
    }
    unitFields.push({ key: 'showScale', label: t('Mostrar barra de escala'), type: 'checkbox', testid: 'show-scale' });
    if (s.showScale) {
      unitFields.push(
        { key: 'scaleBackground', label: t('Recuadro de fondo'), type: 'checkbox', testid: 'scale-background' },
        { key: 'scaleNote', label: t('Texto «Escala en el ecuador»'), type: 'checkbox', testid: 'scale-note' },
        {
          key: 'scalePosition',
          label: t('Posición'),
          type: 'select',
          options: [['bottom-left', t('Abajo izquierda')], ['bottom-right', t('Abajo derecha')], ['top-left', t('Arriba izquierda')], ['top-right', t('Arriba derecha')]],
          testid: 'scale-position',
        },
        { key: 'scaleSize', label: t('Tamaño'), type: 'range', min: 0.3, max: 4, step: 0.1, testid: 'scale-size', title: t('Tamaño de la barra de escala (1 = normal)') },
        { key: 'scaleSegments', label: t('Divisiones'), type: 'range', min: 1, max: 10, step: 1, testid: 'scale-segments' },
        { key: 'scaleColor', label: t('Color'), type: 'color', testid: 'scale-color' },
      );
    }
    const info = h('div', { class: 'info', testid: 'scale-info' });
    const updateInfo = () => {
      const unit = resolveUnit(s);
      const R = s.radiusKm;
      info.replaceChildren(
        h('div', { text: t('Circunferencia: {0}', formatDistance(2 * Math.PI * R, unit)) }),
        h('div', { text: t('Superficie total: {0}', formatArea(4 * Math.PI * R * R, unit)) }),
        h('div', { text: t('1 px del mapa (ecuador) ≈ {0}', formatDistance((2 * Math.PI * R) / this.baseImageSize.w, unit)) }),
      );
    };
    updateInfo();
    const presets = h(
      'div',
      { class: 'presets' },
      ...[
        [t('Tierra'), 6371],
        [t('Marte'), 3390],
        [t('Luna'), 1737],
        [t('Pequeño'), 2000],
        [t('Gigante'), 15000],
      ].map(([name, r]) =>
        h('button', {
          class: 'small',
          onclick: () => {
            s.radiusKm = r as number;
            this.commit();
            this.refreshScale();
            this.refreshProps();
            this.refreshMeasure();
          },
        }, String(name)),
      ),
    );
    box.append(
      buildForm(
        s,
        unitFields,
        (key, value) => {
          if (key === 'radiusKm' && !((value as number) > 0)) s.radiusKm = 1;
          updateInfo();
          this.changed();
          this.redrawOverlay();
        },
        (key) => {
          this.commit();
          this.refreshMeasure();
          this.refreshProps();
          if (key === 'unit' || key === 'showScale' || key === 'scaleNote') this.refreshScale();
        },
        { defaults: defaultSettings, id: 'scale' },
      ),
      h('div', { class: 'row muted small', text: t('Tamaños de referencia:') }),
      presets,
      info,
      h('p', { class: 'muted small', text: t('Las distancias se miden sobre la esfera siguiendo el trazado dibujado. También puedes calibrar la escala midiendo una distancia conocida.') }),
    );
  }

  /** Meridians and parallels over the map (in the flat map, the globe and the exports). */
  refreshGrid(): void {
    const box = this.els.grid;
    box.replaceChildren();
    const s = this.project.settings;
    const fields: FieldDef<typeof s>[] = [{ key: 'grid', label: t('Mostrar meridianos y paralelos'), type: 'checkbox', testid: 'grid' }];
    if (s.grid) {
      fields.push(
        { key: 'gridStep', label: t('Cada'), type: 'select', options: GRID_STEPS.map((d) => [String(d), `${d}°`]), testid: 'grid-step' },
        { key: 'gridLabels', label: t('Grados'), type: 'checkbox', testid: 'grid-labels', title: t('Los grados de cada línea, junto al ecuador y al meridiano 0') },
        { key: 'gridColor', label: t('Color'), type: 'color', testid: 'grid-color' },
        { key: 'gridOpacity', label: t('Opacidad'), type: 'range', min: 0.05, max: 1, step: 0.05, testid: 'grid-opacity' },
      );
    }
    box.append(
      buildForm(
        s,
        fields,
        (key, value) => {
          if (key === 'gridStep') s.gridStep = Number(value);
          this.changed();
        },
        (key) => {
          if (key === 'gridStep') s.gridStep = Number(s.gridStep);
          this.commit();
          if (key === 'grid') this.refreshGrid();
        },
        { defaults: defaultSettings, id: 'grid' },
      ),
    );
  }

  /** The title and legend boxes (exports and flat map): what they say and how they look. */
  refreshDecorations(): void {
    const box = this.els.decor;
    if (!box) return;
    box.replaceChildren();
    const st = this.project.settings;
    const titleFields: FieldDef<TitleSettings>[] = [{ key: 'show', label: t('Mostrar título'), type: 'checkbox', testid: 'title-show' }];
    if (st.title.show) {
      titleFields.push(
        { key: 'text', label: t('Título'), type: 'text', testid: 'title-text', title: t('Vacío: el nombre del proyecto') },
        { key: 'subtitle', label: t('Subtítulo'), type: 'text', testid: 'title-subtitle' },
      );
    }
    // The look is shared by both boxes.
    if (st.title.show || st.legend.show) {
      titleFields.push(
        { key: 'font', label: t('Fuente'), type: 'custom', custom: (value, set) => this.fontControl(String(value), set, 'title-font') },
        { key: 'size', label: t('Tamaño'), type: 'range', min: 0.3, max: 3, step: 0.05, testid: 'title-size' },
        { key: 'color', label: t('Color'), type: 'color', testid: 'title-color' },
        { key: 'background', label: t('Fondo'), type: 'color' },
        { key: 'backgroundOpacity', label: t('Opacidad fondo'), type: 'range', min: 0, max: 1, step: 0.05 },
        { key: 'frame', label: t('Marco'), type: 'select', options: [['none', t('Ninguno')], ['simple', t('Simple')], ['double', t('Doble')]], testid: 'title-frame' },
      );
    }
    const legendFields: FieldDef<LegendSettings>[] = [{ key: 'show', label: t('Mostrar leyenda'), type: 'checkbox', testid: 'legend-show' }];
    if (st.legend.show) {
      legendFields.push(
        { key: 'title', label: t('Encabezado'), type: 'text', testid: 'legend-title' },
        { key: 'size', label: t('Tamaño leyenda'), type: 'range', min: 0.3, max: 3, step: 0.05, testid: 'legend-size' },
      );
    }
    const form = <T extends object>(obj: T, fields: FieldDef<T>[], id: string, defaults: () => T) =>
      buildForm(
        obj,
        fields,
        () => this.redrawDecorations(),
        (key) => {
          this.commit();
          if (key === 'show') this.refreshDecorations();
        },
        { defaults, id },
      );
    box.append(form(st.title, titleFields, 'title', defaultTitle));
    box.append(form(st.legend, legendFields, 'legend', defaultLegend));
    if (st.legend.show) box.append(this.legendEntriesList());
    this.shownLegendKeys = this.legendKeys();
    box.append(h('p', { class: 'muted small', text: t('Salen en las imágenes exportadas y sobre el mapa plano, donde se pueden arrastrar.') }));
  }

  /** The automatic legend entries: show or hide each, and change its text. */
  private legendEntriesList(): HTMLElement {
    const entries = legendEntries(this.project);
    const overrides = this.project.settings.legend.entries;
    const list = h('div', { class: 'legend-entries', testid: 'legend-entries' });
    if (!entries.length) {
      list.append(h('p', { class: 'muted small', text: t('La leyenda está vacía: aparecen los símbolos, rutas y regiones del mapa.') }));
      return list;
    }
    for (const e of entries) {
      // Only what the user changed is kept (an entry back to its defaults is dropped).
      const update = (change: { hidden?: boolean; text?: string }) => {
        const o = { ...overrides[e.key], ...change };
        if (!o.hidden) delete o.hidden;
        if (!o.text) delete o.text;
        if (Object.keys(o).length) overrides[e.key] = o;
        else delete overrides[e.key];
      };
      const visible = h('input', { type: 'checkbox', checked: !e.hidden, title: t('Mostrar en la leyenda'), 'aria-label': t('Mostrar en la leyenda'), testid: 'legend-entry-visible' });
      visible.addEventListener('change', () => {
        update({ hidden: !visible.checked });
        this.commit();
      });
      const text = h('input', { type: 'text', value: overrides[e.key]?.text ?? '', placeholder: e.auto, testid: 'legend-entry-text', spellcheck: false });
      text.addEventListener('input', () => {
        update({ text: text.value });
        this.redrawDecorations();
      });
      text.addEventListener('change', () => this.commit());
      list.append(h('label', { class: 'legend-entry', testid: 'legend-entry', 'data-key': e.key }, visible, text));
    }
    return list;
  }

  /** The title and legend live outside the map texture: only the flat view (and exports) change. */
  private redrawDecorations(): void {
    this.flat.requestRender();
    this.scheduleSave();
  }

  decorationAt(view: MapView, pos: XY): { id: 'title' | 'legend'; frame: Frame; x: number; y: number } | null {
    if (view.kind !== 'flat') return null;
    const frame = this.flat.decorationFrame();
    const ctx = this.compositeCtx;
    // The legend is drawn last, on top.
    const hit = decorationBoxes(ctx, this.project, frame)
      .reverse()
      .find(({ box }) => pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h);
    if (!hit) return null;
    const st = hit.id === 'title' ? this.project.settings.title : this.project.settings.legend;
    // Its place as stored: where its middle is asked to go, which is where it is unless kept in.
    return { id: hit.id, frame, x: (hit.box.x + hit.box.w / 2 - frame.x) / frame.w || st.x, y: (hit.box.y + hit.box.h / 2 - frame.y) / frame.h || st.y };
  }

  moveDecoration(id: 'title' | 'legend', x: number, y: number): void {
    const st = id === 'title' ? this.project.settings.title : this.project.settings.legend;
    st.x = x;
    st.y = y;
    this.flat.requestRender();
  }

  decorationClicked(_id: 'title' | 'legend'): void {
    this.showTab('planet');
    (this.els.decorPanel as HTMLDetailsElement).open = true;
    if (this.compact) this.openDrawer('right');
  }

  refreshGlobeSettings(): void {
    const box = this.els.globeSettings;
    box.replaceChildren();
    const settings: GlobeSettings = this.globe?.settings ?? { ...(this.pendingGlobe ??= defaultGlobe()) };
    const fields: FieldDef<GlobeSettings>[] = [
      { key: 'autoRotate', label: t('Girar automáticamente'), type: 'checkbox', testid: 'globe-autorotate' },
      { key: 'spinSpeed', label: t('Velocidad giro'), type: 'range', min: -90, max: 90, step: 1, unit: '°/s' },
      { key: 'tilt', label: t('Inclinación eje'), type: 'range', min: -90, max: 90, step: 0.5, unit: '°', testid: 'globe-tilt' },
      { key: 'lighting', label: t('Iluminación'), type: 'checkbox' },
      { key: 'atmosphere', label: t('Atmósfera'), type: 'checkbox' },
      { key: 'atmosphereColor', label: t('Color atmósfera'), type: 'color' },
      { key: 'stars', label: t('Estrellas'), type: 'checkbox' },
      { key: 'background', label: t('Fondo'), type: 'color' },
      { key: 'showNorth', label: t('Mostrar norte (brújula y polos)'), type: 'checkbox', testid: 'globe-north' },
      { key: 'showAxis', label: t('Mostrar eje de rotación'), type: 'checkbox', testid: 'globe-axis' },
      { key: 'axisColor', label: t('Color eje (norte)'), type: 'color' },
    ];
    box.append(
      buildForm(
        settings,
        fields,
        () => {
          if (this.globe) this.globe.applySettings(settings);
          else this.pendingGlobe = settings;
          this.scheduleSave();
        },
        () => undefined,
        { defaults: defaultGlobe, id: 'globe' },
      ),
      h('div', { class: 'row' }, h('button', { onclick: () => (this.setView('globe'), this.globe?.resetView()) }, t('Restablecer vista')), h('button', { onclick: () => this.exportGlobePng() }, ...withIcon('world-download', t('Imagen del globo')))),
    );
  }

  private pendingGlobe: GlobeSettings | null = null;

  refreshGif(): void {
    const box = this.els.gif;
    box.replaceChildren();
    const o = this.gifOptions;
    const plan = h('div', { class: 'small muted' });
    const updatePlan = () => {
      const p = gifPlan(o.speed, o.fps);
      plan.textContent = t('{0} fotogramas · {1} s por vuelta', p.frames, formatNumber((p.frames * p.delayMs) / 1000, 1));
    };
    updatePlan();
    const fields: FieldDef<GifOptions>[] = [
      { key: 'size', label: t('Tamaño (px)'), type: 'select', options: [['256', '256'], ['400', '400'], ['512', '512'], ['720', '720']], testid: 'gif-size' },
      { key: 'speed', label: t('Velocidad giro'), type: 'range', min: -180, max: 180, step: 5, unit: '°/s', testid: 'gif-speed' },
      { key: 'fps', label: t('Fotogramas/s'), type: 'range', min: 5, max: 30, step: 1, testid: 'gif-fps' },
      { key: 'tilt', label: t('Inclinación eje'), type: 'range', min: -90, max: 90, step: 0.5, unit: '°', testid: 'gif-tilt' },
      { key: 'elevation', label: t('Ángulo cámara'), type: 'range', min: -80, max: 80, step: 1, unit: '°', testid: 'gif-elevation' },
    ];
    const progress = h('progress', { max: 1, value: 0, hidden: true, testid: 'gif-progress' });
    const result = h('div', { testid: 'gif-result' });
    let abort: AbortController | null = null;
    let gifUrl: string | null = null;
    const clearResult = () => {
      if (gifUrl) URL.revokeObjectURL(gifUrl);
      gifUrl = null;
      this.lastGif = null;
      result.replaceChildren();
    };
    const go = h('button', { class: 'primary', testid: 'gif-create' }, ...withIcon('movie', t('Crear GIF')));
    go.addEventListener('click', async () => {
      if (abort) {
        abort.abort();
        return;
      }
      abort = new AbortController();
      go.replaceChildren(...withIcon('x', t('Cancelar')));
      progress.hidden = false;
      clearResult();
      try {
        const look = this.globe?.settings ?? this.pendingGlobe ?? defaultGlobe();
        const blob = await createGlobeGif(this.composite, look, { ...o, size: Number(o.size) }, (d, t) => {
          progress.max = t;
          progress.value = d;
        }, abort.signal);
        this.lastGif = blob;
        const url = URL.createObjectURL(blob);
        gifUrl = url;
        result.append(
          h('img', { class: 'gif-preview', src: url, alt: t('Vista previa del GIF'), testid: 'gif-preview' }),
          h(
            'div',
            { class: 'row' },
            h('button', { testid: 'gif-download', onclick: () => download(blob, t('{0}-planeta.gif', slugify(this.project.name))) }, ...withIcon('download', t('Descargar GIF ({0} MB)', formatNumber(blob.size / 1024 / 1024, 1)))),
            h('button', {
              class: 'danger',
              testid: 'gif-delete',
              title: t('Eliminar el GIF generado'),
              onclick: () => {
                if (!confirm(t('¿Eliminar el GIF generado? Si no lo has descargado, tendrás que generarlo de nuevo.'))) return;
                clearResult();
              },
            }, ...withIcon('trash', t('Eliminar'))),
          ),
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') this.toast(t('Error al crear el GIF: {0}', (err as Error).message), true);
      } finally {
        abort = null;
        go.replaceChildren(...withIcon('movie', t('Crear GIF')));
        progress.hidden = true;
      }
    });
    box.append(
      buildForm(o, fields, (key, v) => {
        if (key === 'size') o.size = Number(v);
        updatePlan();
        this.scheduleSave();
      }, () => undefined, { defaults: DEFAULT_GIF, id: 'gif' }),
      plan,
      h('div', { class: 'row' }, go),
      progress,
      result,
    );
  }
}

function panel(title: string, open: boolean, ...children: Array<Node | null>): HTMLElement {
  const d = h('details', { class: 'panel', open }, h('summary', { text: title }), h('div', { class: 'panel-body' }, ...children));
  return d;
}

/** Text compared without case or accents, so "region" finds "Región". */
function searchKey(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

function helpLines(): Node[] {
  // Touch screens get the gestures; keyboard shortcuts are of little use there.
  const lines: Array<[string, string]> = touchFirst()
    ? [
        [t('Tocar'), t('Seleccionar, o añadir un punto con la herramienta activa')],
        [t('Arrastrar'), t('Mover el mapa o girar el globo; sobre el elemento seleccionado, moverlo o mover sus puntos')],
        [t('Pellizcar'), 'Zoom'],
        [t('Dos dedos'), t('Desplazar el mapa, también mientras dibujas o editas')],
        [t('Arrastrar un punto ◦'), t('Añadir un vértice entre otros dos')],
        [t('Mantener pulsado un punto'), t('Borrarlo')],
        [t('Terminar'), t('Acabar la ruta o la región que estás dibujando')],
        [t('Tocar el último punto'), t('También termina; en una región, tocar el primero la cierra')],
        [t('Último punto'), t('Quitar el último punto dibujado')],
        [t('Seleccionar varios'), t('Cada toque añade o quita un elemento; arrastrar en un hueco selecciona con un rectángulo')],
        [t('Duplicar · Copiar · Pegar · Estilo'), t('Botones del panel de propiedades')],
        [t('Verlo en el mapa'), t('Botón del panel de propiedades: lleva el mapa a lo seleccionado')],
        [t('Imán'), t('Sobre el mapa, al dibujar: los puntos se pegan a otras regiones y rutas y siguen su borde')],
      ]
    : [
        ['V', t('Seleccionar y editar')],
        ['T', t('Añadir nombre')],
        ['R', t('Dibujar ruta')],
        ['G', t('Dibujar región')],
        ['W', t('Varita: región que sigue los bordes del mapa')],
        ['M', t('Medir distancias')],
        [t('Intro / doble clic / clic derecho'), t('Terminar ruta/región')],
        [t('Clic en el primer vértice'), t('Cerrar la región')],
        ['Esc', t('Cancelar / deseleccionar')],
        [t('Supr'), t('Borrar elemento')],
        [t('Arrastrar'), t('Mover el mapa o girar el globo; sobre el elemento seleccionado, moverlo o mover sus puntos')],
        [t('Arrastrar un punto ◦'), t('Añadir un vértice entre otros dos')],
        [t('Alt+clic'), t('Borrar un punto')],
        [t('Alt al dibujar o arrastrar'), t('Sin imán: el punto no se pega a otras regiones ni rutas')],
        [t('Flechas'), t('Mover lo seleccionado (con Mayús, más rápido)')],
        ['F', t('Ver lo seleccionado en el mapa')],
        [t('Doble clic en la lista de capas'), t('Ver ese elemento en el mapa')],
        [t('Mayús+clic / Mayús+arrastrar'), t('Seleccionar varios')],
        [t('Mayús+clic en la lista de capas'), t('Añadir o quitar de la selección')],
        ['Ctrl+A', t('Seleccionar todo')],
        ['Ctrl+D', t('Duplicar')],
        ['Ctrl+C / Ctrl+X / Ctrl+V', t('Copiar / cortar / pegar')],
        ['Ctrl+Alt+C / Ctrl+Alt+V', t('Copiar / pegar estilo')],
        ['Ctrl+Z / Ctrl+Y', t('Deshacer / rehacer (también Ctrl+Mayús+Z)')],
        ['Ctrl+S / Ctrl+O', t('Guardar / abrir proyecto')],
        [t('Rueda'), 'Zoom'],
      ];
  const touch = touchFirst();
  return [
    h('h3', { text: t('Primeros pasos') }),
    h(
      'ol',
      { class: 'steps' },
      h('li', { text: t('Sube un mapa en proyección equirectangular (proporción 2:1) para que envuelva el planeta sin deformarse. También puedes arrastrarlo a la ventana.') }),
      h('li', { text: t('Elige una herramienta en la barra superior y haz clic en el mapa: nombres, rutas, regiones o la varita, que sigue los bordes del mapa.') }),
      h('li', { text: t('Cambia entre el mapa plano y el globo con los botones de arriba a la izquierda del mapa.') }),
      h('li', { text: t('Exporta imágenes o un GIF desde el menú Exportar.') }),
    ),
    h('h3', { text: t('Dónde se guarda tu trabajo') }),
    h('p', { testid: 'help-storage', text: t('Todo (el mapa, las ediciones y las versiones guardadas) se queda solo en este navegador y en este dispositivo: no se sube a ningún servidor. El navegador puede borrarlo si falta espacio, si borras los datos de navegación o, en Safari, tras unos días sin abrir la web. Para no perder nada, descarga el proyecto con Archivo → Guardar proyecto (Ctrl+S) y guarda ese archivo donde quieras; con Archivo → Abrir proyecto lo recuperas aquí o en otro dispositivo.') }),
    h('p', { class: 'muted', text: t('Las capas de arriba se dibujan encima. Los elementos nuevos van a la capa activa si es del tipo adecuado.') }),
    h('h3', { text: touch ? t('Gestos') : t('Atajos de teclado') }),
    h('div', { class: 'shortcuts' }, ...lines.map(([k, t]) => h('div', {}, h('kbd', { text: k.replace(' ◦', '\u00a0◦') }), h('span', { text: t })))),
    h('p', { class: 'credits muted', text: t('Hecho con three.js, gifenc y Tabler Icons, con licencia MIT.') }),
    h('details', { class: 'licenses', testid: 'third-party-licenses' }, h('summary', { text: t('Licencias de terceros') }), h('pre', { text: THIRD_PARTY_LICENSES })),
  ];
}
