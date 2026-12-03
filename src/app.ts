import { Editor, type EditorHost, type Tool } from './editor';
import type { UV } from './geo';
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
  defaultSettings,
  newLabel,
  newRegion,
  findItem,
  findLayer,
  itemName,
  moveItemToLayer,
  moveLayer,
  newRoute,
  parseProject,
  parseProjectFile,
  type ProjectFile,
  removeLayer,
  serializeProjectFile,
  type LabelPreset,
} from './model';
import { generatePlanetCanvas } from './procedural';
import { drawMarker, renderComposite } from './render';
import { buildForm, download, h, slugify, type CustomControl, type FieldDef } from './dom';
import { TRAVEL_MODES, formatArea, formatDistance, formatDuration, formatNumber, resolveUnit, travelDays } from './units';
import { FlatView } from './views/flat';
import { GlobeView, defaultGlobeSettings as defaultGlobe, type GlobeSettings } from './views/globe';
import type { MapView } from './views/types';
import { createGlobeGif, renderGlobePng, type GifOptions } from './gif';
import { gifPlan } from './gif-plan';
import type { Pixels, WandOptions } from './wand';
import { icon, withIcon, type IconName } from './icons';
import { BASIC_FONTS, GOOGLE_FONT_GROUPS, cleanFamily, googleFamily, googleFontValue, loadGoogleFont } from './fonts';
import { ALL_MARKERS } from './map-icons';
import { loadState, saveState } from './storage';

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
  lonShift: number;
  view: 'flat' | 'globe';
  savedAt: number;
}
const MAX_EXPORT_WIDTH = 8192;

const TOOLS: Array<{ id: Tool; name: string; key: string; icon: IconName }> = [
  { id: 'select', name: 'Seleccionar', key: 'v', icon: 'pointer' },
  { id: 'label', name: 'Nombre', key: 't', icon: 'typography' },
  { id: 'route', name: 'Ruta', key: 'r', icon: 'route' },
  { id: 'region', name: 'Región', key: 'g', icon: 'polygon' },
  { id: 'wand', name: 'Varita', key: 'w', icon: 'wand' },
  { id: 'measure', name: 'Medir', key: 'm', icon: 'ruler-measure' },
];

const ITEM_ICONS: Record<Item['kind'], IconName> = { label: 'typography', route: 'route', region: 'polygon' };

const HINTS: Record<Tool, string> = {
  select:
    'Clic para seleccionar. Arrastra los puntos para editar y los puntos intermedios ◦ para añadir giros. Alt+clic borra un punto. Arrastra el fondo para mover la vista (en el plano, hacia los lados cambia el centro del mapa).',
  label: 'Clic en el mapa para colocar un nombre (elige el tipo arriba). Luego escribe el texto en el panel de propiedades.',
  route: 'Clic para añadir puntos. Doble clic, Intro o clic derecho para terminar. Esc cancela.',
  region: 'Clic para añadir vértices. Clic en el primer punto, doble clic o Intro para cerrar. Esc cancela.',
  wand: 'Clic dentro de una zona del mapa (continente, mar, país…) para crear una región que sigue sus bordes. Ajusta la tolerancia si se queda corta o se desborda.',
  measure: 'Clic para medir distancias entre puntos (también el área encerrada). Esc borra la medición.',
};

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
    if (restored) this.toast('Se ha recuperado tu último mapa.');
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
    this.refreshLayers();
    this.refreshInfo();
    this.refreshToolbar();
  }

  selectionChanged(): void {
    this.refreshLayers();
    this.refreshProps();
  }

  toolChanged(): void {
    this.refreshToolbar();
  }

  measureChanged(): void {
    this.refreshMeasure();
  }

  cursorMoved(uv: UV | null): void {
    const el = this.els.status;
    if (!el) return;
    if (!uv) {
      el.textContent = '—';
      return;
    }
    const ll = uvToLatLon({ u: ((uv.u % 1) + 1) % 1, v: uv.v });
    const lat = `${formatNumber(Math.abs(ll.lat), 2)}° ${ll.lat >= 0 ? 'N' : 'S'}`;
    const lon = `${formatNumber(Math.abs(ll.lon), 2)}° ${ll.lon >= 0 ? 'E' : 'O'}`;
    el.textContent = `${lat}  ${lon}`;
  }

  redrawOverlay(): void {
    this.activeView().requestRender();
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

  /** Downloads the Google fonts used by labels and redraws the map when each one arrives. */
  private loadLabelFonts(): void {
    for (const layer of this.project.layers) {
      for (const item of layer.items) {
        if (item.kind !== 'label') continue;
        const fam = googleFamily(item.font);
        if (!fam || this.requestedFonts.has(fam)) continue;
        this.requestedFonts.add(fam);
        void loadGoogleFont(fam).then((ok) => {
          if (ok) this.renderCompositeNow();
          else {
            // Reported once per session; the fallback font is used meanwhile.
            this.toast(`No se pudo descargar la fuente «${fam}» de Google Fonts; se usa una parecida.`, true);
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
    if (blob) download(blob, `${slugify(this.project.name)}-mapa.png`);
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
      download(this.globePngDataUrl(), `${slugify(this.project.name)}-globo.png`);
    } catch (err) {
      this.toast(`No se pudo crear la imagen del globo: ${(err as Error).message}`, true);
    }
  }

  saveProject(): void {
    const json = serializeProjectFile(this.project, this.baseImageDataUrl, this.seed);
    download(new Blob([json], { type: 'application/json' }), `${slugify(this.project.name)}.globe.json`);
  }

  async openProjectText(text: string): Promise<void> {
    await this.applyProjectFile(parseProjectFile(text));
    this.scheduleSave(true);
    this.toast('Proyecto cargado.');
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
        this.toast(`No se pudo guardar automáticamente en el navegador (${(err as Error).message}). Usa «Guardar» para no perder el trabajo.`, true);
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
    if (!confirm('¿Empezar un mapa nuevo? Se borrará el trabajo actual de este navegador (guárdalo antes con «Guardar» si lo quieres conservar).')) return;
    // Reset synchronously (no await before this point), then overwrite the saved session.
    clearTimeout(this.saveTimer);
    this.project = createProject();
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
    this.toast('Nuevo mapa.');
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
              `Imagen cargada (${img.naturalWidth}×${img.naturalHeight}). Se ha adaptado a proporción 2:1 (equirectangular) para envolver el planeta.`,
            );
          } else this.toast(`Imagen cargada (${img.naturalWidth}×${img.naturalHeight}).`);
        }
        resolve();
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      img.src = url;
    });
  }

  /** Error message if an image is too big to handle safely in the browser, else null. */
  imageTooLarge(w: number, h: number): string | null {
    if (w * h > MAX_IMAGE_PIXELS || Math.max(w, h) > MAX_IMAGE_SIDE) {
      return `La imagen es demasiado grande (${w}×${h}). El máximo es ${MAX_IMAGE_SIDE} px de lado y ${Math.round(MAX_IMAGE_PIXELS / 1e6)} megapíxeles; redúcela antes de subirla.`;
    }
    if (w < 2 || h < 2) return 'La imagen está vacía.';
    return null;
  }

  async loadImageFile(file: File): Promise<void> {
    if (file.size > MAX_FILE_BYTES) {
      this.toast(`El archivo pesa demasiado (${Math.round(file.size / 1e6)} MB, máximo ${MAX_FILE_BYTES / 1e6} MB).`, true);
      return;
    }
    if (!file.type.startsWith('image/')) {
      if (file.name.endsWith('.json')) return this.openProjectText(await file.text());
      this.toast('El archivo no es una imagen.', true);
      return;
    }
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    await this.loadImageUrl(url);
    if (this.project.name === 'Mi mundo') {
      this.project.name = file.name.replace(/\.[^.]+$/, '') || 'Mi mundo';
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
        this.toast(`No se pudo iniciar WebGL: ${(err as Error).message}`, true);
        return;
      }
    }
    this.view = view;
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
    const t = h('div', { class: `toast${error ? ' error' : ''}`, text: message, testid: 'toast', role: 'status' });
    document.body.append(t);
    setTimeout(() => t.remove(), 4500);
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

    const projectName = h('input', { type: 'text', class: 'project-name', value: this.project.name, testid: 'project-name', title: 'Nombre del mundo' });
    projectName.addEventListener('change', () => {
      this.project.name = projectName.value.trim() || 'Mi mundo';
      this.commit();
    });
    this.els.projectName = projectName;

    const toolButtons = TOOLS.map((t) =>
      h('button', {
        testid: `tool-${t.id}`,
        title: `${t.name} (${t.key.toUpperCase()})`,
        onclick: () => this.editor.setTool(t.id),
        'data-tool': t.id,
      }, ...withIcon(t.icon, t.name)),
    );
    this.els.tools = h('div', { class: 'group' }, ...toolButtons);

    const presetSelect = h('select', { testid: 'label-preset', title: 'Tipo de nombre' });
    for (const [id, p] of Object.entries(LABEL_PRESETS)) presetSelect.append(h('option', { value: id, text: p.name }));
    presetSelect.value = this.editor.labelPreset;
    presetSelect.addEventListener('change', () => (this.editor.labelPreset = presetSelect.value as LabelPreset));
    this.els.presetSelect = presetSelect;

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
      class: 'icon reset',
      title: `Restablecer valores predeterminados (tolerancia ${DEFAULT_WAND.tolerance}, simplificar ${DEFAULT_WAND.detail})`,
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
      { class: 'group wand-options', testid: 'wand-options' },
      h('label', { class: 'muted small', title: 'Cuánto puede variar el color dentro de la zona (0–255)' }, 'Tolerancia '),
      num(wo.tolerance, 0, 255, 2, 'wand-tolerance', 'Tolerancia de color (0–255)', (v) => (wo.tolerance = v)),
      h('label', { class: 'muted small', title: 'Simplificación del contorno en píxeles: más alto = menos vértices' }, 'Simplificar '),
      num(wo.detail, 0.5, 20, 0.5, 'wand-detail', 'Simplificación (px)', (v) => (wo.detail = v)),
      h('label', { class: 'muted small', title: 'Ignorar lagos, textos y huecos dentro de la zona' }, holes, ' Rellenar huecos'),
      wandReset,
    );

    this.els.undo = h('button', { class: 'icon', title: 'Deshacer (Ctrl+Z)', testid: 'undo', onclick: () => this.undo() }, icon('arrow-back-up'));
    this.els.redo = h('button', { class: 'icon', title: 'Rehacer (Ctrl+Y)', testid: 'redo', onclick: () => this.redo() }, icon('arrow-forward-up'));
    this.els.btnFlat = h('button', { testid: 'view-flat', onclick: () => this.setView('flat') }, ...withIcon('map', 'Plano'));
    this.els.btnGlobe = h('button', { testid: 'view-globe', onclick: () => this.setView('globe') }, ...withIcon('world', 'Globo'));

    const topbar = h(
      'header',
      { class: 'topbar' },
      h('div', { class: 'brand' }, icon('world', 20), 'Globe Map Editor'),
      projectName,
      h(
        'div',
        { class: 'group' },
        h('button', { class: 'primary', testid: 'upload', onclick: () => this.confirmReplaceImage() && fileInput.click(), title: 'Subir un mapa equirectangular (proporción 2:1)' }, ...withIcon('upload', 'Subir mapa')),
        h('button', { testid: 'random-planet', title: 'Generar un planeta aleatorio', onclick: () => this.randomPlanet() }, ...withIcon('dice-5', 'Aleatorio')),
        fileInput,
        projectInput,
      ),
      h('div', { class: 'sep' }),
      h('div', { class: 'group' }, this.els.btnFlat, this.els.btnGlobe),
      h('div', { class: 'sep' }),
      this.els.tools,
      presetSelect,
      this.els.wandOptions,
      h('div', { class: 'sep' }),
      h('div', { class: 'group' }, this.els.undo, this.els.redo),
      h('div', { class: 'spacer' }),
      h(
        'div',
        { class: 'group' },
        h('button', { testid: 'export-map', title: 'Descargar el mapa plano con todas las capas visibles', onclick: () => this.exportMapPng() }, ...withIcon('map-down', 'Mapa PNG')),
        h('button', { testid: 'export-globe', title: 'Descargar la vista actual del globo', onclick: () => this.exportGlobePng() }, ...withIcon('world-download', 'Globo PNG')),
        h('button', { testid: 'new-project', title: 'Empezar un mapa nuevo', onclick: () => this.newProject() }, ...withIcon('file-plus', 'Nuevo')),
        h('button', { testid: 'save-project', title: 'Guardar proyecto (.json)', onclick: () => this.saveProject() }, ...withIcon('device-floppy', 'Guardar')),
        h('button', { testid: 'open-project', title: 'Abrir proyecto (.json)', onclick: () => this.confirmReplaceProject() && projectInput.click() }, ...withIcon('folder-open', 'Abrir')),
      ),
    );

    // Viewport
    const flatView = h('div', { class: 'view', testid: 'flat-view' });
    const globeView = h('div', { class: 'view', testid: 'globe-view', hidden: true });
    this.els.flatView = flatView;
    this.els.globeView = globeView;
    this.els.hint = h('div', { class: 'hint', testid: 'hint' });
    this.els.status = h('div', { class: 'statusbar', testid: 'status' }, '—');
    const viewport = h(
      'section',
      { class: 'viewport loading', testid: 'viewport' },
      h('div', { class: 'loading-overlay', testid: 'loading' }, 'Cargando…'),
      flatView,
      globeView,
      this.els.hint,
      h('div', { class: 'view-buttons' }, this.buildCentreControl(), h('button', { title: 'Encajar / restablecer vista', testid: 'fit-view', onclick: () => this.fitView(), class: 'icon' }, icon('arrows-maximize'))),
      this.els.status,
      h('div', { class: 'drop-overlay' }, 'Suelta aquí la imagen del mapa o un proyecto .json'),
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

    // Sidebars
    this.els.layers = h('div', { class: 'layers', testid: 'layers' });
    const addType = h('select', { testid: 'new-layer-type' });
    (['labels', 'routes', 'regions'] as LayerType[]).forEach((t) => addType.append(h('option', { value: t, text: LAYER_TYPE_NAMES[t] })));
    const left = h(
      'aside',
      { class: 'left' },
      panel('Capas', true, this.els.layers, h('div', { class: 'add-layer' }, addType, h('button', { testid: 'add-layer', onclick: () => this.addLayer(addType.value as LayerType) }, '+ Capa')), h('p', { class: 'muted small', text: 'Las capas de arriba se dibujan encima. Los elementos nuevos van a la capa activa si es del tipo adecuado.' })),
      panel('Ayuda', false, h('div', { class: 'small muted' }, ...helpLines())),
    );

    this.els.props = h('div', { testid: 'props' });
    this.els.measure = h('div', { testid: 'measure' });
    this.els.scale = h('div', { testid: 'scale' });
    this.els.globeSettings = h('div', { testid: 'globe-settings' });
    this.els.gif = h('div', { testid: 'gif' });
    const right = h(
      'aside',
      { class: 'right' },
      panel('Propiedades', true, this.els.props),
      panel('Medir distancias', true, this.els.measure),
      panel('Escala y unidades', true, this.els.scale),
      panel('Globo', false, this.els.globeSettings),
      panel('Animación GIF', false, this.els.gif),
    );

    this.root.append(topbar, h('main', {}, left, viewport, right));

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

  /** "Centro" box: longitude at the centre of the flat map (drag the map sideways too). */
  private buildCentreControl(): HTMLElement {
    const input = h('input', { type: 'number', min: -180, max: 180, step: 5, value: '0', class: 'exact', testid: 'centre-lon', title: 'Longitud en el centro del mapa plano' });
    const apply = () => {
      const v = Number(input.value);
      if (input.value === '' || !Number.isFinite(v)) return;
      this.flat.setLonShift(v / 360);
    };
    input.addEventListener('input', apply);
    input.addEventListener('change', apply);
    const reset = h('button', { class: 'icon', title: 'Restablecer centro (0°)', testid: 'centre-reset', onclick: () => this.flat.setLonShift(0) }, icon('restore', 14));
    this.els.centreInput = input;
    this.els.centreControl = h(
      'div',
      { class: 'centre-control', title: 'Cambia el meridiano central para dibujar rutas que crucen el borde del mapa. También puedes arrastrar el mapa hacia los lados.' },
      h('span', { class: 'small muted', text: 'Centro' }),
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
    return confirm('Se sustituirá la imagen de tu mapa por otra. Esto no se puede deshacer (los nombres, rutas y regiones se mantienen). ¿Continuar?');
  }

  /** Asks before opening a project over the current work. */
  confirmReplaceProject(): boolean {
    if (!this.baseImageDataUrl && !this.hasEdits()) return true;
    return confirm('Abrir un proyecto reemplazará el mapa y todas las ediciones actuales. Guárdalos antes con «Guardar» si los quieres conservar. ¿Continuar?');
  }

  randomPlanet(): void {
    if (!this.confirmReplaceImage()) return;
    const seed = Math.floor(Math.random() * 1e6);
    this.generatePlanet(seed);
    this.toast(`Planeta aleatorio generado (semilla ${seed}).`);
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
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
    if (mod || e.altKey) return;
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
    this.refreshGlobeSettings();
    this.refreshGif();
    this.redrawOverlay();
  }

  refreshToolbar(): void {
    for (const b of this.els.tools.querySelectorAll('button')) b.classList.toggle('active', b.dataset.tool === this.editor.tool);
    this.els.presetSelect.hidden = this.editor.tool !== 'label';
    this.els.wandOptions.hidden = this.editor.tool !== 'wand';
    (this.els.undo as HTMLButtonElement).disabled = !this.history.canUndo;
    (this.els.redo as HTMLButtonElement).disabled = !this.history.canRedo;
    this.els.btnFlat.classList.toggle('active', this.view === 'flat');
    this.els.btnGlobe.classList.toggle('active', this.view === 'globe');
    this.els.hint.textContent = HINTS[this.editor.tool];
    this.els.viewport.dataset.tool = this.editor.tool;
  }

  refreshLayers(): void {
    const box = this.els.layers;
    box.replaceChildren();
    const layers = [...this.project.layers].reverse();
    for (const layer of layers) {
      const visible = h('input', { type: 'checkbox', checked: layer.visible, title: 'Visible', testid: 'layer-visible' });
      visible.addEventListener('click', (e) => e.stopPropagation());
      visible.addEventListener('change', () => {
        layer.visible = visible.checked;
        this.commit();
      });
      const name = h('input', { type: 'text', value: layer.name, testid: 'layer-name', title: 'Clic para cambiar el nombre de la capa', spellcheck: false });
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
      const opacity = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: String(layer.opacity), title: 'Opacidad', testid: 'layer-opacity' });
      opacity.addEventListener('input', () => {
        layer.opacity = Number(opacity.value);
        this.changed();
      });
      opacity.addEventListener('change', () => this.commit());
      const opacityBox = h('input', { type: 'number', class: 'exact', min: 0, max: 100, step: 5, value: String(Math.round(layer.opacity * 100)), title: 'Opacidad (%)', testid: 'layer-opacity-value' });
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
      const head = h(
        'div',
        { class: 'layer-head', onclick: () => this.setActiveLayer(layer.id) },
        visible,
        name,
        h('span', { class: 'layer-type', text: `${LAYER_TYPE_NAMES[layer.type]} · ${layer.items.length}` }),
      );
      const opts = h(
        'div',
        { class: 'layer-opts' },
        opacity,
        opacityBox,
        h('span', { class: 'muted small', text: '%' }),
        h('button', {
          class: `icon reset${layer.opacity === 1 ? ' is-default' : ''}`,
          title: 'Restablecer opacidad (100 %)',
          testid: 'layer-opacity-reset',
          onclick: stop(() => {
            layer.opacity = 1;
            this.commit();
          }),
        }, icon('restore', 14)),
        h('button', { class: 'icon', title: 'Subir capa', testid: 'layer-up', onclick: stop(() => moveLayer(this.project, layer.id, 1) && this.commit()) }, icon('arrow-up', 14)),
        h('button', { class: 'icon', title: 'Bajar capa', testid: 'layer-down', onclick: stop(() => moveLayer(this.project, layer.id, -1) && this.commit()) }, icon('arrow-down', 14)),
        h('button', {
          class: 'icon danger',
          title: 'Eliminar capa',
          testid: 'layer-delete',
          onclick: stop(() => {
            if (layer.items.length && !confirm(`¿Eliminar la capa «${layer.name}» y sus ${layer.items.length} elementos?`)) return;
            removeLayer(this.project, layer.id);
            if (this.editor.selectedId && !findItem(this.project, this.editor.selectedId)) this.editor.select(null);
            if (this.activeLayerId === layer.id) this.activeLayerId = this.project.layers[this.project.layers.length - 1]?.id ?? null;
            this.commit();
            this.refreshProps();
          }),
        }, icon('trash', 14)),
      );
      const items = h('ul', { class: 'items' });
      for (const item of [...layer.items].reverse()) {
        items.append(
          h('li', {
            class: item.id === this.editor.selectedId ? 'selected' : '',
            testid: 'layer-item',
            onclick: () => {
              this.editor.setTool('select');
              this.editor.select(item.id);
            },
          }, icon(ITEM_ICONS[item.kind], 13), itemName(item) || '(sin nombre)'),
        );
      }
      box.append(
        h(
          'div',
          { class: `layer${layer.id === this.activeLayerId ? ' active' : ''}`, testid: 'layer', 'data-layer-id': layer.id, 'data-layer-type': layer.type },
          head,
          opts,
          layer.items.length ? items : null,
        ),
      );
    }
  }

  private itemFormCommit = () => this.commit();

  refreshProps(): void {
    const box = this.els.props;
    box.replaceChildren();
    const found = this.editor.selectedId ? findItem(this.project, this.editor.selectedId) : null;
    if (!found) {
      box.append(h('p', { class: 'muted', text: 'Selecciona un elemento del mapa o de la lista de capas para editarlo. Usa las herramientas de la barra superior para crear nombres, rutas y regiones.' }));
      return;
    }
    const { item, layer } = found;
    const live = () => this.changed();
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
      h('div', { class: 'row' }, h('span', { class: 'muted', text: 'Capa' }), move),
      h('div', { class: 'row' }, h('button', { class: 'danger', testid: 'delete-item', onclick: () => this.editor.deleteSelected() }, ...withIcon('trash', 'Eliminar')), h('button', { onclick: () => this.editor.select(null) }, 'Deseleccionar')),
    );
  }

  /**
   * Font menu: basic fonts, a selection of Google Fonts and "another Google font…" where any
   * family name can be typed. Google fonts are downloaded before they are applied.
   */
  private fontControl(value: string, set: (value: unknown, commit: boolean) => void): CustomControl {
    const OTHER = '__other__';
    const select = h('select', { testid: 'label-font' });
    const basic = h('optgroup', { label: 'Básicas (sin descarga)' });
    for (const f of BASIC_FONTS) basic.append(h('option', { value: f.value, text: f.name }));
    select.append(basic);
    for (const g of GOOGLE_FONT_GROUPS) {
      const group = h('optgroup', { label: `Google Fonts · ${g.name}` });
      for (const fam of g.families) group.append(h('option', { value: googleFontValue(fam), text: fam }));
      select.append(group);
    }
    const custom = h('optgroup', { label: 'Google Fonts · Otras' });
    custom.append(h('option', { value: OTHER, text: 'Otra fuente de Google Fonts…' }));
    select.append(custom);
    const status = h('div', { class: 'muted small font-status', testid: 'font-status' });
    const nameInput = h('input', { type: 'text', placeholder: 'Nombre exacto, p. ej. Lobster', testid: 'font-other-name', spellcheck: false, maxLength: 60 });
    const useBtn = h('button', { type: 'button', testid: 'font-other-use' }, 'Usar');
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
      status.textContent = `Descargando «${fam}» de Google Fonts…`;
      const ok = await loadGoogleFont(fam);
      if (!ok) {
        status.textContent = `No se pudo cargar «${fam}». Revisa el nombre (como aparece en fonts.google.com) o la conexión.`;
        select.value = current;
        return;
      }
      status.textContent = `«${fam}» viene de Google Fonts; se guarda para usarla sin conexión.`;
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
        status.textContent = 'Escribe solo letras, números y espacios, como en fonts.google.com.';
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
    if (fam) status.textContent = `«${fam}» viene de Google Fonts.`;
    return { element: h('div', { class: 'font-control' }, select, other, status), update: (v) => {
      show(String(v));
      status.textContent = '';
    } };
  }

  /** Grid of map symbols (shapes and icons) drawn exactly as they appear on the map. */
  private markerControl(value: Marker, set: (value: unknown, commit: boolean) => void): CustomControl {
    const grid = h('div', { class: 'marker-grid', role: 'radiogroup', 'aria-label': 'Símbolo' });
    const buttons = new Map<Marker, HTMLButtonElement>();
    const mark = (v: Marker) => {
      for (const [id, b] of buttons) {
        b.classList.toggle('active', id === v);
        b.setAttribute('aria-checked', String(id === v));
      }
    };
    for (const m of ALL_MARKERS) {
      const c = h('canvas', { width: 44, height: 44 });
      const ctx = c.getContext('2d')!;
      ctx.translate(22, 22);
      if (m.id === 'none') {
        ctx.strokeStyle = '#8b97a8';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-9, 9);
        ctx.lineTo(9, -9);
        ctx.stroke();
      } else drawMarker(ctx, m.id, 30, '#e6edf3', 'transparent');
      const b = h('button', { type: 'button', class: 'marker-btn', title: m.name, role: 'radio', 'aria-label': m.name, testid: `marker-${m.id}`, onclick: () => {
        mark(m.id);
        set(m.id, true);
      } }, c);
      buttons.set(m.id, b);
      grid.append(b);
    }
    mark(value);
    return { element: grid, update: (v) => mark(v as Marker) };
  }

  private labelForm(item: LabelItem, live: () => void): HTMLElement {
    const fields: FieldDef<LabelItem>[] = [
      { key: 'text', label: 'Texto', type: 'text', testid: 'label-text' },
      { key: 'font', label: 'Fuente', type: 'custom', custom: (value, set) => this.fontControl(String(value), set) },
      { key: 'size', label: 'Tamaño', type: 'range', min: 6, max: 140, step: 1, testid: 'label-size' },
      { key: 'color', label: 'Color', type: 'color', testid: 'label-color' },
      { key: 'halo', label: 'Contorno', type: 'color' },
      { key: 'spacing', label: 'Espaciado', type: 'range', min: 0, max: 40, step: 1 },
      { key: 'rotation', label: 'Rotación', type: 'range', min: -90, max: 90, step: 1, unit: '°' },
      { key: 'marker', label: 'Símbolo', type: 'custom', custom: (value, set) => this.markerControl(value as Marker, set) },
      { key: 'bold', label: 'Negrita', type: 'checkbox' },
      { key: 'italic', label: 'Cursiva', type: 'checkbox' },
      { key: 'uppercase', label: 'Mayúsculas', type: 'checkbox' },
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
    wrap.append(buildForm(item, fields, live, this.itemFormCommit, { defaults, id: 'label' }), h('div', { class: 'row muted small', text: 'Estilos rápidos:' }), presets);
    return wrap;
  }

  private routeForm(item: RouteItem, live: () => void): HTMLElement {
    const fields: FieldDef<RouteItem>[] = [
      { key: 'name', label: 'Nombre', type: 'text', testid: 'route-name' },
      { key: 'color', label: 'Color', type: 'color' },
      { key: 'width', label: 'Grosor', type: 'range', min: 1, max: 14, step: 0.5 },
      { key: 'dash', label: 'Trazo', type: 'select', options: [['solid', 'Continuo'], ['dashed', 'Discontinuo'], ['dotted', 'Punteado']] },
      { key: 'smooth', label: 'Curvas suaves', type: 'checkbox', testid: 'route-smooth' },
      { key: 'arrow', label: 'Flecha al final', type: 'checkbox' },
      { key: 'showName', label: 'Mostrar nombre', type: 'checkbox' },
      { key: 'showDistance', label: 'Mostrar distancia', type: 'checkbox', testid: 'route-show-distance' },
      { key: 'showDuration', label: 'Mostrar duración', type: 'checkbox', testid: 'route-show-duration' },
      { key: 'mode', label: 'Medio', type: 'select', options: TRAVEL_MODES.map((m) => [m.id, `${m.name} (${m.kmPerDay} km/día)`]), testid: 'route-mode' },
      { key: 'kmPerDay', label: 'Velocidad (km/día)', type: 'number', min: 0.1, step: 1, testid: 'route-speed' },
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
      { key: 'name', label: 'Nombre', type: 'text', testid: 'region-name' },
      { key: 'showName', label: 'Mostrar nombre', type: 'checkbox' },
      { key: 'showArea', label: 'Mostrar superficie', type: 'checkbox', testid: 'region-show-area' },
      { key: 'fill', label: 'Relleno', type: 'color' },
      { key: 'fillOpacity', label: 'Opacidad relleno', type: 'range', min: 0, max: 1, step: 0.05, testid: 'region-fill-opacity', title: 'Opacidad del relleno: 0 = transparente, 1 = opaco' },
      { key: 'stroke', label: 'Borde', type: 'color' },
      { key: 'strokeWidth', label: 'Grosor borde', type: 'range', min: 0, max: 14, step: 0.5 },
      { key: 'dash', label: 'Trazo', type: 'select', options: [['solid', 'Continuo'], ['dashed', 'Discontinuo'], ['dotted', 'Punteado']] },
      { key: 'smooth', label: 'Bordes suaves', type: 'checkbox' },
      { key: 'labelSize', label: 'Tamaño texto', type: 'range', min: 8, max: 120, step: 1 },
      { key: 'labelColor', label: 'Color texto', type: 'color' },
    ];
    return buildForm(item, fields, live, this.itemFormCommit, { defaults: () => newRegion([], '', continent), id: 'region' });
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
      lines.push(`Posición: ${formatNumber(ll.lat, 2)}°, ${formatNumber(ll.lon, 2)}°`);
    } else if (item.kind === 'route') {
      const km = pathLength(item.points, item.smooth, R);
      lines.push(`Distancia: ${formatDistance(km, unit)}`);
      lines.push(`Duración: ${formatDuration(travelDays(km, item.kmPerDay))}`);
      lines.push(`Puntos: ${item.points.length}`);
    } else {
      lines.push(`Superficie: ${formatArea(polygonArea(item.points, R, item.smooth), unit)}`);
      lines.push(`Perímetro: ${formatDistance(pathLength(item.points, item.smooth, R, true), unit)}`);
      lines.push(`Vértices: ${item.points.length}`);
    }
    box.replaceChildren(...lines.map((l) => h('div', { text: l })));
  }

  refreshMeasure(): void {
    const box = this.els.measure;
    box.replaceChildren();
    const info = this.editor.measureInfo();
    if (!info) {
      box.append(
        h('p', { class: 'muted', text: 'Activa la herramienta «Medir» (M) y haz clic en dos o más puntos del mapa o del globo.' }),
        h('button', { testid: 'measure-start', onclick: () => this.editor.setTool('measure') }, ...withIcon('ruler-measure', 'Medir')),
      );
      return;
    }
    const unit = resolveUnit(this.project.settings);
    const target = h('input', { type: 'number', min: 0, step: 'any', value: formatNumber(info.pathKm / unit.km, 2).replace(/\./g, '').replace(',', '.'), testid: 'calibrate-value' });
    box.append(
      h('div', { class: 'info', testid: 'measure-result', text: info.text }),
      h('div', { class: 'small muted', text: `Calibrar la escala: este recorrido mide en realidad…` }),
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
            this.toast(`Escala calibrada: radio del planeta ${formatDistance(this.project.settings.radiusKm, unit)}.`);
          },
        }, 'Aplicar'),
      ),
      h(
        'div',
        { class: 'row' },
        h('button', {
          testid: 'measure-to-route',
          onclick: () => {
            const route = newRoute(this.editor.measure, 'Ruta medida');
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
        }, 'Convertir en ruta'),
        h('button', {
          testid: 'measure-clear',
          onclick: () => {
            this.editor.measure = [];
            this.refreshMeasure();
            this.redrawOverlay();
          },
        }, 'Borrar'),
      ),
    );
  }

  refreshScale(): void {
    const box = this.els.scale;
    box.replaceChildren();
    const s = this.project.settings;
    const unitFields: FieldDef<typeof s>[] = [
      { key: 'radiusKm', label: 'Radio (km)', type: 'number', min: 1, step: 'any', testid: 'radius' },
      { key: 'unit', label: 'Unidad', type: 'select', options: [['km', 'Kilómetros'], ['mi', 'Millas'], ['leguas', 'Leguas'], ['custom', 'Personalizada']], testid: 'unit' },
    ];
    if (s.unit === 'custom') {
      unitFields.push({ key: 'customUnitName', label: 'Nombre unidad', type: 'text', testid: 'custom-unit-name' });
      unitFields.push({ key: 'customUnitKm', label: 'km por unidad', type: 'number', min: 0.0001, step: 'any', testid: 'custom-unit-km' });
    }
    unitFields.push({ key: 'showScale', label: 'Mostrar barra de escala', type: 'checkbox', testid: 'show-scale' });
    if (s.showScale) {
      unitFields.push(
        { key: 'scaleBackground', label: 'Recuadro de fondo', type: 'checkbox', testid: 'scale-background' },
        { key: 'scaleNote', label: 'Texto «Escala en el ecuador»', type: 'checkbox', testid: 'scale-note' },
        {
          key: 'scalePosition',
          label: 'Posición',
          type: 'select',
          options: [['bottom-left', 'Abajo izquierda'], ['bottom-right', 'Abajo derecha'], ['top-left', 'Arriba izquierda'], ['top-right', 'Arriba derecha']],
          testid: 'scale-position',
        },
        { key: 'scaleSize', label: 'Tamaño', type: 'range', min: 0.3, max: 4, step: 0.1, testid: 'scale-size', title: 'Tamaño de la barra de escala (1 = normal)' },
        { key: 'scaleSegments', label: 'Divisiones', type: 'range', min: 1, max: 10, step: 1, testid: 'scale-segments' },
        { key: 'scaleColor', label: 'Color', type: 'color', testid: 'scale-color' },
      );
    }
    const info = h('div', { class: 'info', testid: 'scale-info' });
    const updateInfo = () => {
      const unit = resolveUnit(s);
      const R = s.radiusKm;
      info.replaceChildren(
        h('div', { text: `Circunferencia: ${formatDistance(2 * Math.PI * R, unit)}` }),
        h('div', { text: `Superficie total: ${formatArea(4 * Math.PI * R * R, unit)}` }),
        h('div', { text: `1 px del mapa (ecuador) ≈ ${formatDistance((2 * Math.PI * R) / this.baseImageSize.w, unit)}` }),
      );
    };
    updateInfo();
    const presets = h(
      'div',
      { class: 'presets' },
      ...[
        ['Tierra', 6371],
        ['Marte', 3390],
        ['Luna', 1737],
        ['Pequeño', 2000],
        ['Gigante', 15000],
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
      h('div', { class: 'row muted small', text: 'Tamaños de referencia:' }),
      presets,
      info,
      h('p', { class: 'muted small', text: 'Las distancias se miden sobre la esfera siguiendo el trazado dibujado. También puedes calibrar la escala midiendo una distancia conocida.' }),
    );
  }

  refreshGlobeSettings(): void {
    const box = this.els.globeSettings;
    box.replaceChildren();
    const settings: GlobeSettings = this.globe?.settings ?? { ...(this.pendingGlobe ??= defaultGlobe()) };
    const fields: FieldDef<GlobeSettings>[] = [
      { key: 'autoRotate', label: 'Girar automáticamente', type: 'checkbox', testid: 'globe-autorotate' },
      { key: 'spinSpeed', label: 'Velocidad giro', type: 'range', min: -90, max: 90, step: 1, unit: '°/s' },
      { key: 'tilt', label: 'Inclinación eje', type: 'range', min: -90, max: 90, step: 0.5, unit: '°', testid: 'globe-tilt' },
      { key: 'lighting', label: 'Iluminación', type: 'checkbox' },
      { key: 'atmosphere', label: 'Atmósfera', type: 'checkbox' },
      { key: 'atmosphereColor', label: 'Color atmósfera', type: 'color' },
      { key: 'stars', label: 'Estrellas', type: 'checkbox' },
      { key: 'background', label: 'Fondo', type: 'color' },
      { key: 'showNorth', label: 'Mostrar norte (brújula y polos)', type: 'checkbox', testid: 'globe-north' },
      { key: 'showAxis', label: 'Mostrar eje de rotación', type: 'checkbox', testid: 'globe-axis' },
      { key: 'axisColor', label: 'Color eje (norte)', type: 'color' },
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
      h('div', { class: 'row' }, h('button', { onclick: () => (this.setView('globe'), this.globe?.resetView()) }, 'Restablecer vista'), h('button', { onclick: () => this.exportGlobePng() }, ...withIcon('world-download', 'Imagen del globo'))),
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
      plan.textContent = `${p.frames} fotogramas · ${formatNumber((p.frames * p.delayMs) / 1000, 1)} s por vuelta`;
    };
    updatePlan();
    const fields: FieldDef<GifOptions>[] = [
      { key: 'size', label: 'Tamaño (px)', type: 'select', options: [['256', '256'], ['400', '400'], ['512', '512'], ['720', '720']], testid: 'gif-size' },
      { key: 'speed', label: 'Velocidad giro', type: 'range', min: -180, max: 180, step: 5, unit: '°/s', testid: 'gif-speed' },
      { key: 'fps', label: 'Fotogramas/s', type: 'range', min: 5, max: 30, step: 1, testid: 'gif-fps' },
      { key: 'tilt', label: 'Inclinación eje', type: 'range', min: -90, max: 90, step: 0.5, unit: '°', testid: 'gif-tilt' },
      { key: 'elevation', label: 'Ángulo cámara', type: 'range', min: -80, max: 80, step: 1, unit: '°', testid: 'gif-elevation' },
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
    const go = h('button', { class: 'primary', testid: 'gif-create' }, ...withIcon('movie', 'Crear GIF'));
    go.addEventListener('click', async () => {
      if (abort) {
        abort.abort();
        return;
      }
      abort = new AbortController();
      go.replaceChildren(...withIcon('x', 'Cancelar'));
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
          h('img', { class: 'gif-preview', src: url, alt: 'Vista previa del GIF', testid: 'gif-preview' }),
          h(
            'div',
            { class: 'row' },
            h('button', { testid: 'gif-download', onclick: () => download(blob, `${slugify(this.project.name)}-planeta.gif`) }, ...withIcon('download', `Descargar GIF (${formatNumber(blob.size / 1024 / 1024, 1)} MB)`)),
            h('button', {
              class: 'danger',
              testid: 'gif-delete',
              title: 'Eliminar el GIF generado',
              onclick: () => {
                if (!confirm('¿Eliminar el GIF generado? Si no lo has descargado, tendrás que generarlo de nuevo.')) return;
                clearResult();
              },
            }, ...withIcon('trash', 'Eliminar')),
          ),
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') this.toast(`Error al crear el GIF: ${(err as Error).message}`, true);
      } finally {
        abort = null;
        go.replaceChildren(...withIcon('movie', 'Crear GIF'));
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

function helpLines(): Node[] {
  const lines: Array<[string, string]> = [
    ['V', 'Seleccionar y editar'],
    ['T', 'Añadir nombre'],
    ['R', 'Dibujar ruta'],
    ['G', 'Dibujar región'],
    ['W', 'Varita: región que sigue los bordes del mapa'],
    ['M', 'Medir distancias'],
    ['Intro', 'Terminar ruta/región'],
    ['Esc', 'Cancelar / deseleccionar'],
    ['Supr', 'Borrar elemento'],
    ['Alt+clic', 'Borrar un punto'],
    ['Ctrl+Z / Ctrl+Y', 'Deshacer / rehacer'],
    ['Rueda', 'Zoom'],
  ];
  return [
    h('p', { text: 'Sube un mapa en proyección equirectangular (proporción 2:1) para que envuelva el planeta sin deformarse.' }),
    ...lines.map(([k, t]) => h('div', {}, h('kbd', { text: k }), ` ${t}`)),
  ];
}
