/**
 * Pictures of the map: the whole flat map (PNG, SVG), an area of it chosen with a rectangle,
 * and the globe as seen. The scale bar, title and legend are drawn into them.
 */
import type { App } from '../app';
import { download, h, slugify } from '../dom';
import { t } from '../i18n';
import { icon, withIcon } from '../icons';
import { parseArea, type MapArea } from '../model';
import { areaHeight, renderComposite } from '../render';
import { renderGlobePng } from '../gif';
import { renderMapSvg } from '../svg-export';
import { formatNumber } from '../units';
import { defaultGlobeSettings } from '../views/globe';
import { MAX_EXPORT_WIDTH } from './common';

export class Exports {
  /** The bar over the map while choosing an area: its size, the image width and the downloads. */
  readonly areaBar: HTMLElement;
  private readonly area: { info: HTMLElement; size: HTMLElement; width: HTMLInputElement; widthBox: HTMLElement; png: HTMLButtonElement; svg: HTMLButtonElement };
  /** Output width of an area export, in pixels (set from the area's own resolution when chosen). */
  private areaWidth = 2048;

  constructor(private readonly app: App) {
    const width = h('input', { type: 'number', class: 'exact', min: 200, max: MAX_EXPORT_WIDTH, step: 1, testid: 'area-width', title: t('Ancho de la imagen en píxeles') });
    width.addEventListener('change', () => {
      const v = Number(width.value);
      if (Number.isFinite(v) && v > 0) this.areaWidth = v;
      this.refreshAreaBar();
    });
    const size = h('span', { class: 'muted area-size', testid: 'area-size' });
    this.area = {
      info: h('span', { class: 'area-info', testid: 'area-info' }),
      size,
      width,
      widthBox: h('label', { class: 'area-width', title: t('Ancho de la imagen en píxeles') }, width, size),
      png: h('button', { class: 'primary', testid: 'area-png', title: t('Descargar la zona como imagen PNG'), onclick: () => void this.areaPng() }, ...withIcon('photo-down', 'PNG')),
      svg: h('button', { testid: 'area-svg', title: t('Descargar la zona como SVG'), onclick: () => this.areaSvg() }, ...withIcon('file-vector', 'SVG')),
    };
    const close = h('button', { class: 'icon', testid: 'area-close', title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: () => app.editor.setTool('select') }, icon('x', 16));
    this.areaBar = h('div', { class: 'draw-actions area-actions', testid: 'area-actions', hidden: true }, icon('crop', 18), this.area.info, this.area.widthBox, this.area.png, this.area.svg, close);
  }

  private get fileName(): string {
    return slugify(this.app.project.name);
  }

  /** Width of a whole-map export: the map image's own, within limits. */
  private mapWidth(maxWidth = MAX_EXPORT_WIDTH): number {
    return Math.max(1024, Math.min(maxWidth, this.app.baseImageSize.w));
  }

  /** Full-resolution map with every visible layer, the scale bar, title and legend. */
  mapCanvas(maxWidth = MAX_EXPORT_WIDTH): HTMLCanvasElement {
    const app = this.app;
    const canvas = document.createElement('canvas');
    canvas.width = this.mapWidth(maxWidth);
    canvas.height = Math.round(canvas.width / 2);
    renderComposite(canvas.getContext('2d')!, { width: canvas.width, height: canvas.height, image: app.baseImage, project: app.project, includeScale: true });
    return canvas;
  }

  async mapPng(): Promise<void> {
    const blob = await toPng(this.mapCanvas());
    if (blob) download(blob, t('{0}-mapa.png', this.fileName));
    this.offerTip();
  }

  /** The flat map as SVG: each layer a group, text as text, the base image embedded. */
  mapSvg(): void {
    const svg = renderMapSvg(this.app.project, this.app.baseImage, this.mapWidth());
    download(new Blob([svg], { type: 'image/svg+xml' }), t('{0}-mapa.svg', this.fileName));
    this.offerTip();
  }

  /** After a first export without them: the title and legend exist. */
  offerTip(): void {
    const st = this.app.project.settings;
    if (!st.title.show && !st.legend.show) this.app.tips.offer('legend', t('Puedes añadir un título y una leyenda a la imagen en Planeta → Título y leyenda.'));
  }

  /** The planet as PNG, rendered off-screen so it works from either view. */
  globePngDataUrl(size = 1600): string {
    const app = this.app;
    const look = app.globe?.settings ?? app.pendingGlobe ?? defaultGlobeSettings();
    const view = app.globe ? { camera: app.globe.camera.position.clone().sub(app.globe.controls.target), spin: app.globe.globe.spinGroup.rotation.y } : undefined;
    return renderGlobePng(app.composite, look, size, view);
  }

  globePng(): void {
    try {
      download(this.globePngDataUrl(), t('{0}-globo.png', this.fileName));
    } catch (err) {
      this.app.toast(t('No se pudo crear la imagen del globo: {0}', (err as Error).message), true);
    }
  }

  // ---------------------------------------------------------------- area

  /** "Export → Area of the map…": the flat map, where a rectangle is dragged to choose it. */
  startArea(): void {
    const app = this.app;
    app.setView('flat');
    if (app.shell.compact) app.shell.openDrawer(null);
    app.editor.select(null);
    app.editor.setTool('area');
    const a = app.project.settings.exportArea;
    if (a) this.areaWidth = this.defaultAreaWidth(a);
    this.refreshAreaBar();
  }

  /** The rectangle dragged with the area tool, from flat-view screen corners to map units. */
  areaChosen(b: { x0: number; y0: number; x1: number; y1: number }): void {
    if (Math.abs(b.x1 - b.x0) < 8 || Math.abs(b.y1 - b.y0) < 8) return;
    const f = this.app.flat;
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
    this.app.project.settings.exportArea = area;
    this.areaWidth = this.defaultAreaWidth(area);
    this.app.commit();
  }

  /** The chosen area with every visible layer, the scale bar, title and legend. */
  areaCanvas(): HTMLCanvasElement | null {
    const app = this.app;
    const a = app.project.settings.exportArea;
    if (!a) return null;
    const { w, h: hgt } = this.areaSize(a);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = hgt;
    renderComposite(canvas.getContext('2d')!, { width: w, height: hgt, image: app.baseImage, project: app.project, includeScale: true, area: a });
    return canvas;
  }

  async areaPng(): Promise<void> {
    const canvas = this.areaCanvas();
    const blob = canvas && (await toPng(canvas));
    if (blob) download(blob, t('{0}-zona.png', this.fileName));
  }

  areaSvg(): void {
    const a = this.app.project.settings.exportArea;
    if (!a) return;
    const svg = renderMapSvg(this.app.project, this.app.baseImage, this.areaSize(a).w, true, a);
    download(new Blob([svg], { type: 'image/svg+xml' }), t('{0}-zona.svg', this.fileName));
  }

  refreshAreaBar(): void {
    const app = this.app;
    const ui = this.area;
    this.areaBar.hidden = app.editor.tool !== 'area';
    const a = app.project.settings.exportArea;
    ui.png.disabled = !a;
    ui.svg.disabled = !a;
    ui.widthBox.hidden = !a;
    if (!a) {
      ui.info.textContent = t('Arrastra sobre el mapa para elegir la zona');
      return;
    }
    const deg = (x: number) => formatNumber(x, x < 10 ? 1 : 0);
    ui.info.textContent = `${deg((a.u1 - a.u0) * 360)}° × ${deg((a.v1 - a.v0) * 180)}°`;
    const { w, h: hgt } = this.areaSize(a);
    if (document.activeElement !== ui.width) ui.width.value = String(w);
    ui.size.textContent = `× ${hgt} px`;
  }

  /** As many pixels as the map image has in that area (at least 1024, at most the export limit). */
  private defaultAreaWidth(a: MapArea): number {
    return Math.round(Math.min(MAX_EXPORT_WIDTH, Math.max(1024, (a.u1 - a.u0) * this.app.baseImageSize.w)));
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
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
