/**
 * The map area: the flat and globe views, the controls floating over them (view switch,
 * centre longitude, fit, drawer buttons, drawing buttons), the pointer's coordinates, and
 * dropping a map image or a project onto it.
 */
import type { App } from '../app';
import { h } from '../dom';
import type { UV } from '../geo';
import { uvToLatLon } from '../geo';
import { t } from '../i18n';
import { icon, withIcon, type IconName } from '../icons';
import { formatNumber } from '../units';
import type { Side } from './shell';

export class Viewport {
  readonly element: HTMLElement;
  readonly flatElement = h('div', { class: 'view', testid: 'flat-view' });
  readonly globeElement = h('div', { class: 'view', testid: 'globe-view', hidden: true });
  private readonly status = h('div', { class: 'statusbar', testid: 'status', hidden: true });
  private readonly flatButton: HTMLElement;
  private readonly globeButton: HTMLElement;
  private readonly centre: HTMLElement;
  private readonly centreInput: HTMLInputElement;
  private readonly drawActions: HTMLElement;
  private readonly drawFinish: HTMLButtonElement;

  constructor(private readonly app: App) {
    this.flatButton = h('button', { testid: 'view-flat', title: t('Mapa plano'), onclick: () => app.setView('flat') }, ...withIcon('map', t('Plano')));
    this.globeButton = h('button', { testid: 'view-globe', title: t('Globo 3D'), onclick: () => app.setView('globe') }, ...withIcon('world', t('Globo')));
    const drawerButton = (side: Side, testid: string, name: IconName, label: string) =>
      h('button', { class: 'icon drawer-button', testid, title: label, 'aria-label': label, onclick: () => app.shell.openDrawer(side) }, icon(name, 20));

    // "Centro": longitude at the centre of the flat map (the map can be dragged sideways too).
    this.centreInput = h('input', { type: 'number', min: -180, max: 180, step: 5, value: '0', class: 'exact', testid: 'centre-lon', title: t('Longitud en el centro del mapa plano') });
    const applyCentre = () => {
      const v = Number(this.centreInput.value);
      if (this.centreInput.value !== '' && Number.isFinite(v)) app.flat.setCentreLon(v);
    };
    this.centreInput.addEventListener('input', applyCentre);
    this.centreInput.addEventListener('change', applyCentre);
    this.centre = h(
      'div',
      { class: 'centre-control floating', title: t('Cambia el meridiano central para dibujar rutas que crucen el borde del mapa. También puedes arrastrar el mapa hacia los lados.') },
      h('span', { class: 'small muted', text: t('Centro') }),
      this.centreInput,
      h('span', { class: 'small muted', text: '°' }),
      h('button', { class: 'icon', title: t('Restablecer centro (0°)'), testid: 'centre-reset', onclick: () => app.flat.setCentreLon(0) }, icon('restore', 14)),
    );

    // Finish / undo point / cancel while drawing: the touch version of Enter, Backspace, Esc.
    this.drawFinish = h('button', { class: 'primary', testid: 'draw-finish', onclick: () => app.editor.finishDrawing() }, ...withIcon('check', t('Terminar')));
    this.drawActions = h(
      'div',
      { class: 'draw-actions', testid: 'draw-actions', hidden: true },
      this.drawFinish,
      h('button', { class: 'draw-secondary', testid: 'draw-undo', title: t('Quitar el último punto'), 'aria-label': t('Quitar el último punto'), onclick: () => app.editor.undoPoint() }, ...withIcon('arrow-back-up', t('Último punto'))),
      h('button', { class: 'draw-secondary', testid: 'draw-cancel', title: t('Cancelar'), 'aria-label': t('Cancelar'), onclick: () => app.editor.escape() }, ...withIcon('x', t('Cancelar'))),
    );

    this.element = h(
      'section',
      { class: 'viewport loading', testid: 'viewport' },
      h('div', { class: 'loading-overlay', testid: 'loading' }, t('Cargando…')),
      this.flatElement,
      this.globeElement,
      h(
        'div',
        { class: 'overlay-start' },
        h('div', { class: 'overlay-row' }, h('div', { class: 'segmented view-switch floating' }, this.flatButton, this.globeButton), drawerButton('left', 'open-layers', 'stack-2', t('Capas'))),
        app.toolbar.options,
      ),
      h(
        'div',
        { class: 'overlay-end' },
        this.centre,
        h('button', { class: 'icon floating', title: t('Encajar / restablecer vista'), 'aria-label': t('Encajar / restablecer vista'), testid: 'fit-view', onclick: () => app.fitView() }, icon('arrows-maximize', 18)),
        drawerButton('right', 'open-props', 'adjustments-horizontal', t('Propiedades')),
      ),
      h('div', { class: 'overlay-bottom' }, app.tips.element, app.toolbar.hint, this.drawActions, app.exports.areaBar),
      this.status,
      h('div', { class: 'drop-overlay' }, h('div', {}, icon('upload', 32), h('div', { text: t('Suelta aquí la imagen del mapa o un proyecto .json') }))),
    );
    this.acceptDrops();
  }

  /** The saved map (or a generated one) is on screen: no more "Loading…". */
  loaded(): void {
    this.element.classList.remove('loading');
  }

  refresh(): void {
    const app = this.app;
    this.flatButton.classList.toggle('active', app.view === 'flat');
    this.globeButton.classList.toggle('active', app.view === 'globe');
    this.flatElement.hidden = app.view !== 'flat';
    this.globeElement.hidden = app.view !== 'globe';
    this.centre.hidden = app.view !== 'flat';
    this.element.dataset.tool = app.editor.tool;
    this.refreshDrawActions();
  }

  refreshDrawActions(): void {
    const editor = this.app.editor;
    const drawing = editor.drawingCount;
    const measuring = editor.tool === 'measure' && editor.measure.length > 0;
    this.drawActions.hidden = !drawing && !measuring;
    this.drawFinish.hidden = !drawing;
    this.drawFinish.disabled = drawing < (editor.tool === 'route' ? 2 : 3);
  }

  /** Shows the flat map's centre longitude (unless it is being typed). */
  syncCentre(): void {
    if (document.activeElement === this.centreInput) return;
    this.centreInput.value = String(Math.round(this.app.flat.centreLon * 10) / 10);
  }

  /** Latitude and longitude under the pointer. */
  showCursor(uv: UV | null): void {
    this.status.hidden = !uv;
    if (!uv) return;
    const ll = uvToLatLon({ u: ((uv.u % 1) + 1) % 1, v: uv.v });
    const lat = `${formatNumber(Math.abs(ll.lat), 2)}° ${ll.lat >= 0 ? 'N' : 'S'}`;
    const lon = `${formatNumber(Math.abs(ll.lon), 2)}° ${ll.lon >= 0 ? 'E' : t('O')}`;
    this.status.textContent = `${lat}  ${lon}`;
  }

  private acceptDrops(): void {
    const el = this.element;
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.classList.add('dragging');
    });
    el.addEventListener('dragleave', () => el.classList.remove('dragging'));
    el.addEventListener('drop', async (e) => {
      e.preventDefault();
      el.classList.remove('dragging');
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      const isProject = f.name.endsWith('.json');
      if (!(await (isProject ? this.app.confirmReplaceProject() : this.app.confirmReplaceImage()))) return;
      this.app.loadFile(f).catch((err: Error) => this.app.toast(err.message, true));
    });
  }
}
