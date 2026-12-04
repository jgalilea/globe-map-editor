/**
 * Measuring (properties tab, while the measure tool is in use): the distance between the points
 * clicked, calibrating the planet's size with a known distance, and turning it into a route.
 */
import type { App } from '../app';
import { h } from '../dom';
import { t } from '../i18n';
import { addItem, newRoute } from '../model';
import { formatDistance, formatNumber, resolveUnit } from '../units';

export class MeasurePanel {
  private readonly box = h('div', { testid: 'measure' });
  readonly section = h('section', { class: 'section', testid: 'measure-section' }, h('h3', { text: t('Medir distancias') }), this.box);

  constructor(private readonly app: App) {}

  /** Shown while measuring, or while a measurement is left on the map. */
  get active(): boolean {
    return this.app.editor.tool === 'measure' || this.app.editor.measure.length > 0;
  }

  refresh(): void {
    const app = this.app;
    this.box.replaceChildren();
    const info = app.editor.measureInfo();
    if (!info) {
      this.box.append(h('p', { class: 'muted', text: t('Haz clic en dos o más puntos del mapa o del globo para medir la distancia entre ellos.') }));
      return;
    }
    const unit = resolveUnit(app.project.settings);
    const target = h('input', { type: 'number', min: 0, step: 'any', value: formatNumber(info.pathKm / unit.km, 2).replace(/\./g, '').replace(',', '.'), testid: 'calibrate-value' });
    const calibrate = () => {
      const desired = Number(target.value) * unit.km;
      if (!(desired > 0) || !(info.pathKm > 0)) return;
      app.project.settings.radiusKm *= desired / info.pathKm;
      app.commit();
      app.planet.refreshScale();
      this.refresh();
      app.props.refresh();
      app.toast(t('Escala calibrada: radio del planeta {0}.', formatDistance(app.project.settings.radiusKm, unit)));
    };
    const toRoute = () => {
      const route = newRoute(app.editor.measure, t('Ruta medida'));
      route.smooth = false;
      app.editor.measure = [];
      const layer = app.project.layers.find((l) => l.id === app.activeLayerId && l.type === 'routes') ?? null;
      app.activeLayerId = addItem(app.project, route, layer?.id).id;
      app.editor.setTool('select');
      app.editor.select(route.id);
      app.commit();
      this.refresh();
    };
    const clear = () => {
      app.editor.measure = [];
      this.refresh();
      app.redrawOverlay();
    };
    this.box.append(
      h('div', { class: 'info', testid: 'measure-result', text: info.text }),
      h('div', { class: 'small muted', text: t('Calibrar la escala: este recorrido mide en realidad…') }),
      h('div', { class: 'row' }, target, h('span', { text: unit.name }), h('button', { testid: 'calibrate', onclick: calibrate }, t('Aplicar'))),
      h('div', { class: 'row' }, h('button', { testid: 'measure-to-route', onclick: toRoute }, t('Convertir en ruta')), h('button', { testid: 'measure-clear', onclick: clear }, t('Borrar'))),
    );
  }
}
