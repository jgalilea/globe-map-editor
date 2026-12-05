/**
 * The application: the project and its map image, the undo history, the picture the views
 * show (the "composite": the map with every layer drawn on it), loading and saving, and the
 * interface modules (in ui/), which it builds and keeps up to date.
 */
import { Autosave, type Session, type SessionImage } from './autosave';
import { Backup, parseBackup } from './backup';
import { Editor, itemsBounds, type EditorHost } from './editor';
import { googleFamily, loadGoogleFont } from './fonts';
import type { UV, XY } from './geo';
import { History } from './history';
import { download, h, slugify } from './dom';
import { t } from './i18n';
import {
  LAYER_TYPE_NAMES,
  applyStyle,
  createLayer,
  createProject,
  findItem,
  findLayer,
  itemStyle,
  parseProject,
  parseProjectFile,
  safeImageUrl,
  serializeProjectFile,
  type ItemStyle,
  type Layer,
  type LayerType,
  type Project,
  type ProjectFile,
} from './model';
import { generatePlanetCanvas } from './procedural';
import { renderComposite, type Frame } from './render';
import { Tips } from './tips';
import { FlatView } from './views/flat';
import { GlobeView, defaultGlobeSettings, type GlobeSettings } from './views/globe';
import type { MapView } from './views/types';
import type { GifOptions } from './gif';
import type { Pixels } from './wand';
import { touchFirst } from './ui/common';
import { DecorationsPanel, type DecorationId } from './ui/decorations-panel';
import { Exports } from './ui/exports';
import { DEFAULT_GIF, GifPanel } from './ui/gif-panel';
import { installKeyboard } from './ui/keyboard';
import { LayersPanel } from './ui/layers-panel';
import { MeasurePanel } from './ui/measure-panel';
import { PlanetPanel } from './ui/planet-panel';
import { PropsPanel } from './ui/props-panel';
import { Shell } from './ui/shell';
import { ask } from './ui/confirm';
import { Toolbar } from './ui/toolbar';
import { Topbar } from './ui/topbar';
import { VersionsDialog } from './ui/versions-dialog';
import { Viewport } from './ui/viewport';

/** Widest composite: the map is drawn at most this wide (the globe's texture too). */
const MAX_WORKING_WIDTH = 4096;
/** Limits for uploads, so a huge or malicious file cannot exhaust the browser's memory. */
const MAX_IMAGE_SIDE = 16384;
const MAX_IMAGE_PIXELS = 134_217_728; // 128 MP
const MAX_FILE_BYTES = 200_000_000;
/** Changes in a visit before the tip about saved versions. */
const VERSIONS_TIP_AFTER = 40;

export class App implements EditorHost {
  // ---------------------------------------------------------------- state
  project: Project = createProject();
  activeLayerId: string | null = null;
  /** The map image: an uploaded picture or a generated planet. */
  baseImage: CanvasImageSource | null = null;
  baseImageSize = { w: 2048, h: 1024 };
  /** The uploaded picture as a data URL (null for a generated planet). */
  baseImageDataUrl: string | null = null;
  /** The generated planet's seed (null for an uploaded picture). */
  seed: number | null = null;
  view: 'flat' | 'globe' = 'flat';
  /** Globe settings chosen (or restored) before the globe was first shown. */
  pendingGlobe: GlobeSettings | null = null;
  gifOptions: GifOptions = { ...DEFAULT_GIF };
  /** Copied look of a name, route or region, to give to others of the same kind. */
  styleClip: ItemStyle | null = null;
  /** False until the saved session (or the default planet) is on screen. */
  isReady = false;

  /** The map with every visible layer drawn on it: what the views show. */
  readonly composite = document.createElement('canvas');
  readonly compositeCtx: CanvasRenderingContext2D;
  readonly editor: Editor;
  readonly history: History;
  flat!: FlatView;
  globe: GlobeView | null = null;

  // ---------------------------------------------------------------- services
  /** First-time tips, and notices the user must see. */
  readonly tips = new Tips();
  /** Keeping the work: asks the browser to keep it, and reminds to download a copy. */
  readonly backup = new Backup(this.tips, () => this.saveProject());
  readonly autosave = new Autosave(
    () => this.sessionToSave(),
    (message) => this.toast(message, true),
  );

  // ---------------------------------------------------------------- interface
  readonly toolbar: Toolbar;
  readonly exports: Exports;
  readonly viewport: Viewport;
  readonly layers: LayersPanel;
  readonly measure: MeasurePanel;
  readonly props: PropsPanel;
  readonly planet: PlanetPanel;
  readonly decorations: DecorationsPanel;
  readonly gifPanel: GifPanel;
  readonly versions: VersionsDialog;
  readonly topbar: Topbar;
  readonly shell: Shell;

  /** Changes made in this visit (the tip about saved versions waits for real work). */
  private commits = 0;
  /** Items there were at the last selection change (to tell a new name from a selected one). */
  private itemCount = 0;
  private renderQueued = 0;
  private pixelCache: { source: CanvasImageSource; pixels: Pixels } | null = null;
  /** Google fonts already asked for (so each one is requested and reported once). */
  private requestedFonts = new Set<string>();

  constructor(private readonly root: HTMLElement) {
    this.composite.width = 2048;
    this.composite.height = 1024;
    this.compositeCtx = this.composite.getContext('2d')!;
    this.editor = new Editor(this);
    this.activeLayerId = this.project.layers[this.project.layers.length - 1].id;
    this.history = new History(this.snapshot());

    // Built in this order: each may use the ones before it.
    this.toolbar = new Toolbar(this);
    this.exports = new Exports(this);
    this.viewport = new Viewport(this);
    this.layers = new LayersPanel(this);
    this.measure = new MeasurePanel(this);
    this.props = new PropsPanel(this);
    this.planet = new PlanetPanel(this);
    this.decorations = new DecorationsPanel(this);
    this.gifPanel = new GifPanel(this);
    this.versions = new VersionsDialog(this);
    this.topbar = new Topbar(this);
    this.shell = new Shell({
      layers: this.layers.elements,
      viewport: this.viewport.element,
      props: this.props.elements,
      planet: [this.planet.scalePanel, this.planet.gridPanel, this.decorations.panel, this.planet.globePanel, this.gifPanel.panel],
    });
    root.append(this.topbar.element, this.shell.element, this.topbar.helpDialog, this.versions.element);

    this.flat = new FlatView(this.viewport.flatElement, () => this.composite, () => this.project, (ctx, view) => this.editor.drawOverlay(ctx, view));
    this.flat.onShiftChange = () => {
      this.viewport.syncCentre();
      this.autosave.schedule();
    };
    this.editor.attach(this.flat);
    this.flat.setActive(true);
    root.dataset.view = 'flat';
    installKeyboard(this);
    this.refreshAll();
  }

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
    this.viewport.loaded();
    this.flat.requestRender();
    if (restored) this.toast(t('Se ha recuperado tu último mapa.'));
    return restored;
  }

  // ---------------------------------------------------------------- editor host

  imagePixels(): Pixels | null {
    const src = this.baseImage;
    if (!src) return null;
    if (this.pixelCache?.source === src) return this.pixelCache.pixels;
    const w = Math.min(2048, this.baseImageSize.w);
    const hgt = Math.round(w / 2);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = hgt;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, w, hgt);
    const pixels: Pixels = { data: ctx.getImageData(0, 0, w, hgt).data, width: w, height: hgt };
    this.pixelCache = { source: src, pixels };
    return pixels;
  }

  notify(message: string, error = false): void {
    this.toast(message, error);
  }

  compositeWidth(): number {
    return this.composite.width;
  }

  /** Something is changing (a drag, a slider): redraw soon, record nothing yet. */
  changed(): void {
    if (this.renderQueued) return;
    this.renderQueued = requestAnimationFrame(() => {
      this.renderQueued = 0;
      this.renderCompositeNow();
      this.props.refreshInfo();
    });
  }

  /** A change is done: redraw, record it (undo), save it, and update the panels. */
  commit(): void {
    if (this.renderQueued) {
      cancelAnimationFrame(this.renderQueued);
      this.renderQueued = 0;
    }
    this.renderCompositeNow();
    this.history.push(this.snapshot());
    this.autosave.schedule();
    this.backup.changed();
    if (++this.commits === VERSIONS_TIP_AFTER) this.tips.offer('versions', t('Antes de un cambio grande, guarda una copia en Archivo → Versiones guardadas, para poder volver.'));
    this.layers.refresh();
    this.props.refreshInfo();
    this.refreshToolbar();
    this.decorations.refreshIfEntriesChanged();
  }

  selectionChanged(): void {
    this.layers.refresh();
    this.props.refresh();
    this.offerSelectionTip();
    const item = this.editor.selected;
    if (item) this.shell.showTab('props');
    // On a phone, a new name needs its text typed in the properties panel: open it.
    const total = this.project.layers.reduce((n, l) => n + l.items.length, 0);
    if (this.shell.compact && item?.kind === 'label' && total > this.itemCount) this.shell.openDrawer('right');
    this.itemCount = total;
  }

  toolChanged(): void {
    this.refreshToolbar();
    const tool = this.editor.tool;
    if (tool === 'route' || tool === 'region') {
      this.tips.offer(
        'snap',
        touchFirst()
          ? t('Los puntos se pegan a los bordes de las regiones y rutas cercanas (imán). Se quita con la casilla «Imán».')
          : t('Los puntos se pegan a los bordes de las regiones y rutas cercanas (imán). Mantén Alt para soltarlos, o quita la casilla «Imán».'),
      );
    }
    if (tool === 'measure') this.shell.showTab('props');
  }

  measureChanged(): void {
    this.measure.refresh();
    this.props.refreshPane();
  }

  cursorMoved(uv: UV | null): void {
    this.viewport.showCursor(uv);
  }

  redrawOverlay(): void {
    this.activeView().requestRender();
    this.viewport.refreshDrawActions();
  }

  areaChosen(box: { x0: number; y0: number; x1: number; y1: number }): void {
    this.exports.areaChosen(box);
  }

  decorationAt(view: MapView, pos: XY): { id: DecorationId; frame: Frame; x: number; y: number } | null {
    return this.decorations.at(view, pos);
  }

  moveDecoration(id: DecorationId, x: number, y: number): void {
    this.decorations.move(id, x, y);
  }

  decorationClicked(): void {
    this.decorations.reveal();
  }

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

  // ---------------------------------------------------------------- history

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
      this.autosave.schedule();
    }
  }

  redo(): void {
    const s = this.history.redo();
    if (s) {
      this.restore(s);
      this.autosave.schedule();
    }
  }

  // ---------------------------------------------------------------- the composite

  private workingSize(w: number): { w: number; h: number } {
    const maxTex = this.globe?.maxTextureSize ?? 4096;
    const width = Math.max(512, Math.min(MAX_WORKING_WIDTH, maxTex, w));
    return { w: width, h: Math.round(width / 2) };
  }

  private resizeComposite(): void {
    const { w, h: hgt } = this.workingSize(this.baseImageSize.w);
    if (this.composite.width === w && this.composite.height === hgt) return;
    this.composite.width = w;
    this.composite.height = hgt;
    // A new size needs a fresh GPU texture.
    this.globe?.texture.dispose();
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
    this.loadFonts();
  }

  /** Downloads the Google fonts the map uses, and redraws it when each arrives. */
  private loadFonts(): void {
    const { layers, settings } = this.project;
    const fonts = layers.flatMap((l) => l.items).flatMap((i) => (i.kind === 'route' ? [] : [i.font]));
    if (settings.title.show || settings.legend.show) fonts.push(settings.title.font);
    for (const font of fonts) {
      const fam = googleFamily(font);
      if (!fam || this.requestedFonts.has(fam)) continue;
      this.requestedFonts.add(fam);
      void loadGoogleFont(fam).then((ok) => {
        if (ok) this.renderCompositeNow();
        // Said once a visit; a similar font is used meanwhile.
        else this.toast(t('No se pudo descargar la fuente «{0}» de Google Fonts; se usa una parecida.', fam), true);
      });
    }
  }

  // ---------------------------------------------------------------- views

  activeView(): MapView {
    return this.view === 'globe' && this.globe ? this.globe : this.flat;
  }

  /** The globe is made the first time it is shown (WebGL is not started until then). */
  ensureGlobe(): GlobeView {
    if (!this.globe) {
      this.globe = new GlobeView(this.viewport.globeElement, this.composite, (ctx, view) => this.editor.drawOverlay(ctx, view));
      // Keep the settings chosen (or restored) before the globe existed.
      if (this.pendingGlobe) this.globe.applySettings(this.pendingGlobe);
      this.pendingGlobe = null;
      this.editor.attach(this.globe);
      this.resizeComposite();
      this.renderCompositeNow();
      // The "Globe" panel now edits the live settings.
      this.planet.refreshGlobe();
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
    this.flat.setActive(view === 'flat');
    this.globe?.setActive(view === 'globe');
    this.root.dataset.view = view;
    this.refreshToolbar();
    this.autosave.schedule();
  }

  fitView(): void {
    if (this.view === 'globe') this.globe?.resetView();
    else this.flat.fit();
  }

  /** Centres the map or the globe on the selected items (and closes a drawer that hides it). */
  focusSelection(): boolean {
    const box = itemsBounds(this.editor.selectedItems);
    if (!box) return false;
    if (this.shell.compact) this.shell.openDrawer(null);
    this.activeView().focus(box);
    return true;
  }

  // ---------------------------------------------------------------- project files

  saveProject(): void {
    const json = serializeProjectFile(this.project, this.baseImageDataUrl, this.seed);
    download(new Blob([json], { type: 'application/json' }), `${slugify(this.project.name)}.globe.json`);
    this.backup.saved();
    this.autosave.schedule();
  }

  async openProjectText(text: string): Promise<void> {
    await this.applyProjectFile(parseProjectFile(text));
    // It came from a file: that file is the copy.
    this.backup.saved();
    this.autosave.schedule(true);
    this.toast(t('Proyecto cargado.'));
  }

  /**
   * Puts a project and its map on screen, as a fresh start of the undo history. Every way in
   * (a file, the saved session, a saved version) comes here, so the image is checked here.
   */
  async applyProjectFile(file: ProjectFile): Promise<void> {
    const image = safeImageUrl(file.image);
    if (image) await this.loadImageUrl(image, false);
    else this.generatePlanet(file.seed ?? 7, false);
    this.project = file.project;
    this.editor.selectedId = null;
    this.activeLayerId = this.project.layers[this.project.layers.length - 1]?.id ?? null;
    this.history.reset(this.snapshot());
    this.renderCompositeNow();
    this.refreshAll();
  }

  /** True if there is work that loading something else would throw away. */
  hasEdits(): boolean {
    return this.project.layers.some((l) => l.items.length > 0) || this.history.canUndo;
  }

  /** Asks before opening a project over the current work. */
  async confirmReplaceProject(): Promise<boolean> {
    if (!this.baseImageDataUrl && !this.hasEdits()) return true;
    return ask({
      title: t('¿Abrir otro proyecto?'),
      message: t('Reemplazará el mapa y todas las ediciones actuales. Si los quieres conservar, guárdalos antes con «Archivo → Guardar proyecto».'),
      confirm: t('Abrir proyecto'),
      icon: 'folder-open',
    });
  }

  /** Starts over with an empty project and a generated planet. */
  async newProject(): Promise<void> {
    const go = await ask({
      title: t('¿Empezar un mapa nuevo?'),
      message: t('Se borrará el trabajo actual de este navegador. Si lo quieres conservar, guárdalo antes con «Archivo → Guardar proyecto».'),
      confirm: t('Empezar de nuevo'),
      danger: true,
    });
    if (!go) return;
    // Reset all at once (no await in between), then overwrite the saved session.
    this.autosave.cancel();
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
    this.autosave.schedule(true);
    this.autosave.saved = this.autosave.saveNow();
    await this.autosave.saved;
    this.toast(t('Nuevo mapa.'));
  }

  // ---------------------------------------------------------------- autosave

  private sessionToSave(): { session: Session; image: SessionImage } {
    return {
      session: {
        version: 1,
        project: this.snapshot(),
        globe: this.globe?.settings ?? this.pendingGlobe ?? defaultGlobeSettings(),
        gif: { ...this.gifOptions },
        wand: { ...this.editor.wandOptions },
        snap: this.editor.snapEnabled,
        backup: this.backup.state,
        lonShift: this.flat.lonShift,
        view: this.view,
        savedAt: Date.now(),
      },
      image: { image: this.baseImageDataUrl, seed: this.seed },
    };
  }

  /** Restores the last session saved in this browser. Returns true if there was one. */
  private async restoreAutosave(): Promise<boolean> {
    const saved = await this.autosave.load();
    if (!saved) return false;
    const { session, image } = saved;
    try {
      await this.applyProjectFile({ app: 'globe-map-editor', project: parseProject(session.project), image: image.image, seed: image.seed });
    } catch {
      return false;
    }
    this.autosave.imageSaved();
    Object.assign(this.gifOptions, session.gif ?? {});
    Object.assign(this.editor.wandOptions, session.wand ?? {});
    this.editor.snapEnabled = session.snap ?? true;
    this.toolbar.syncOptions();
    this.backup.state = parseBackup(session.backup);
    this.pendingGlobe = { ...defaultGlobeSettings(), ...(session.globe ?? {}) };
    this.globe?.applySettings(this.pendingGlobe);
    this.flat.setLonShift(session.lonShift ?? 0);
    this.viewport.syncCentre();
    this.refreshAll();
    if (session.view === 'globe') this.setView('globe');
    return true;
  }

  // ---------------------------------------------------------------- the map image

  generatePlanet(seed: number, reset = true): void {
    this.baseImage = generatePlanetCanvas(1024, 512, seed);
    this.baseImageSize = { w: 2048, h: 1024 };
    this.baseImageDataUrl = null;
    this.seed = seed;
    this.resizeComposite();
    if (reset) {
      this.renderCompositeNow();
      this.autosave.schedule(true);
    }
  }

  async randomPlanet(): Promise<void> {
    if (!(await this.confirmReplaceImage())) return;
    const seed = Math.floor(Math.random() * 1e6);
    this.generatePlanet(seed);
    this.toast(t('Planeta aleatorio generado (semilla {0}).', seed));
  }

  /** Asks before replacing an uploaded map image (cannot be undone). */
  async confirmReplaceImage(): Promise<boolean> {
    if (!this.baseImageDataUrl) return true;
    return ask({
      title: t('¿Sustituir la imagen del mapa?'),
      message: t('Tu imagen se cambiará por otra y esto no se puede deshacer. Los nombres, rutas y regiones se mantienen.'),
      confirm: t('Sustituir'),
      danger: true,
    });
  }

  /** Error message if an image is too big to handle safely in the browser, else null. */
  imageTooLarge(w: number, hgt: number): string | null {
    if (w * hgt > MAX_IMAGE_PIXELS || Math.max(w, hgt) > MAX_IMAGE_SIDE) {
      return t('La imagen es demasiado grande ({0}×{1}). El máximo es {2} px de lado y {3} megapíxeles; redúcela antes de subirla.', w, hgt, MAX_IMAGE_SIDE, Math.round(MAX_IMAGE_PIXELS / 1e6));
    }
    if (w < 2 || hgt < 2) return t('La imagen está vacía.');
    return null;
  }

  /** Uses a picture as the map. `notify`: an upload (say so and save it), not a restore. */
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
        if (notify) {
          this.autosave.schedule(true);
          const size = [img.naturalWidth, img.naturalHeight] as const;
          if (Math.abs(img.naturalWidth / img.naturalHeight - 2) > 0.05) {
            this.toast(t('Imagen cargada ({0}×{1}). Se ha adaptado a proporción 2:1 (equirectangular) para envolver el planeta.', ...size));
          } else this.toast(t('Imagen cargada ({0}×{1}).', ...size));
        }
        resolve();
      };
      img.onerror = () => reject(new Error(t('No se pudo leer la imagen.')));
      img.src = url;
    });
  }

  /** A file chosen or dropped: a map image, or a project (.json). */
  async loadFile(file: File): Promise<void> {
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
    // A new world takes the picture's name.
    if (this.project.name === t('Mi mundo')) {
      this.project.name = file.name.replace(/\.[^.]+$/, '') || t('Mi mundo');
      this.topbar.refresh();
    }
  }

  // ---------------------------------------------------------------- editing commands

  addLayer(type: LayerType): Layer {
    const n = this.project.layers.filter((l) => l.type === type).length + 1;
    const layer = createLayer(type, `${LAYER_TYPE_NAMES[type]} ${n}`);
    this.project.layers.push(layer);
    this.activeLayerId = layer.id;
    this.commit();
    return layer;
  }

  copySelection(): void {
    const n = this.editor.copySelection();
    if (n) this.notify(n === 1 ? t('Copiado') : t('{0} elementos copiados', n));
    this.props.refresh();
  }

  cutSelection(): void {
    const n = this.editor.cutSelection();
    if (n) this.notify(n === 1 ? t('Cortado') : t('{0} elementos cortados', n));
  }

  paste(): void {
    if (!this.editor.paste()) this.notify(t('No hay nada copiado'));
  }

  copyStyle(): void {
    const item = this.editor.selectedItems[0];
    if (!item) return;
    this.styleClip = itemStyle(item);
    this.notify(t('Estilo copiado: selecciona otros y pulsa «Pegar estilo»'));
    this.props.refresh();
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
    this.props.refresh();
    this.notify(n === 1 ? t('Estilo pegado') : t('Estilo pegado en {0} elementos', n));
  }

  // ---------------------------------------------------------------- interface

  toast(message: string, error = false): void {
    const el = h('div', { class: `toast${error ? ' error' : ''}`, text: message, testid: 'toast', role: 'status' });
    document.body.append(el);
    setTimeout(() => el.remove(), 4500);
  }

  /** The tool, view and history changed: the toolbar and what depends on them. */
  refreshToolbar(): void {
    this.toolbar.refresh();
    this.viewport.refresh();
    this.exports.refreshAreaBar();
    this.props.refreshPane();
  }

  /** Everything shown from the project (after it was replaced, undone or restored). */
  refreshAll(): void {
    this.topbar.refresh();
    this.refreshToolbar();
    this.layers.refresh();
    this.props.refresh();
    this.measure.refresh();
    this.planet.refresh();
    this.decorations.refresh();
    this.gifPanel.refresh();
    this.redrawOverlay();
  }
}
