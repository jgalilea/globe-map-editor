/** Planet tab: scale and units, the grid of meridians and parallels, and the globe's look. */
import type { App } from '../app';
import { buildForm, h, type FieldDef } from '../dom';
import { t } from '../i18n';
import { withIcon } from '../icons';
import { GRID_STEPS, defaultSettings, type Settings } from '../model';
import { formatArea, formatDistance, resolveUnit } from '../units';
import { defaultGlobeSettings, type GlobeSettings } from '../views/globe';
import { panel } from './common';

/** Planet sizes to start from (radius in km). */
const REFERENCE_SIZES: Array<[string, number]> = [
  [t('Tierra'), 6371],
  [t('Marte'), 3390],
  [t('Luna'), 1737],
  [t('Pequeño'), 2000],
  [t('Gigante'), 15000],
];

export class PlanetPanel {
  private readonly scale = h('div', { testid: 'scale' });
  private readonly grid = h('div', { testid: 'grid-settings' });
  private readonly globe = h('div', { testid: 'globe-settings' });
  readonly scalePanel = panel(t('Escala y unidades'), true, this.scale);
  readonly gridPanel = panel(t('Cuadrícula'), false, this.grid);
  readonly globePanel = panel(t('Globo'), false, this.globe);

  constructor(private readonly app: App) {}

  refresh(): void {
    this.refreshScale();
    this.refreshGrid();
    this.refreshGlobe();
  }

  refreshScale(): void {
    const app = this.app;
    const s = app.project.settings;
    const fields: FieldDef<Settings>[] = [
      { key: 'radiusKm', label: t('Radio (km)'), type: 'number', min: 1, step: 'any', testid: 'radius' },
      { key: 'unit', label: t('Unidad'), type: 'select', options: [['km', t('Kilómetros')], ['mi', t('Millas')], ['leguas', t('Leguas')], ['custom', t('Personalizada')]], testid: 'unit' },
    ];
    if (s.unit === 'custom') {
      fields.push(
        { key: 'customUnitName', label: t('Nombre unidad'), type: 'text', testid: 'custom-unit-name' },
        { key: 'customUnitKm', label: t('km por unidad'), type: 'number', min: 0.0001, step: 'any', testid: 'custom-unit-km' },
      );
    }
    fields.push({ key: 'showScale', label: t('Mostrar barra de escala'), type: 'checkbox', testid: 'show-scale' });
    if (s.showScale) {
      fields.push(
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
        h('div', { text: t('1 px del mapa (ecuador) ≈ {0}', formatDistance((2 * Math.PI * R) / app.baseImageSize.w, unit)) }),
      );
    };
    updateInfo();
    // Distances depend on the scale: whatever shows one is redrawn.
    const scaleChanged = () => {
      app.measure.refresh();
      app.props.refresh();
    };
    const presets = h(
      'div',
      { class: 'presets' },
      ...REFERENCE_SIZES.map(([name, r]) =>
        h('button', {
          class: 'small',
          onclick: () => {
            s.radiusKm = r;
            app.commit();
            this.refreshScale();
            scaleChanged();
          },
        }, name),
      ),
    );
    this.scale.replaceChildren(
      buildForm(
        s,
        fields,
        (key, value) => {
          if (key === 'radiusKm' && !((value as number) > 0)) s.radiusKm = 1;
          updateInfo();
          app.changed();
          app.redrawOverlay();
        },
        (key) => {
          app.commit();
          scaleChanged();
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
    const app = this.app;
    const s = app.project.settings;
    const fields: FieldDef<Settings>[] = [{ key: 'grid', label: t('Mostrar meridianos y paralelos'), type: 'checkbox', testid: 'grid' }];
    if (s.grid) {
      fields.push(
        { key: 'gridStep', label: t('Cada'), type: 'select', options: GRID_STEPS.map((d) => [String(d), `${d}°`]), testid: 'grid-step' },
        { key: 'gridLabels', label: t('Grados'), type: 'checkbox', testid: 'grid-labels', title: t('Los grados de cada línea, junto al ecuador y al meridiano 0') },
        { key: 'gridColor', label: t('Color'), type: 'color', testid: 'grid-color' },
        { key: 'gridOpacity', label: t('Opacidad'), type: 'range', min: 0.05, max: 1, step: 0.05, testid: 'grid-opacity' },
      );
    }
    this.grid.replaceChildren(
      buildForm(
        s,
        fields,
        (key, value) => {
          // The menu gives text; the step is a number.
          if (key === 'gridStep') s.gridStep = Number(value);
          app.changed();
        },
        (key) => {
          if (key === 'gridStep') s.gridStep = Number(s.gridStep);
          app.commit();
          if (key === 'grid') this.refreshGrid();
        },
        { defaults: defaultSettings, id: 'grid' },
      ),
    );
  }

  /** The globe's look. Before the globe is first shown, the settings wait in `pendingGlobe`. */
  refreshGlobe(): void {
    const app = this.app;
    const settings: GlobeSettings = app.globe?.settings ?? { ...(app.pendingGlobe ??= defaultGlobeSettings()) };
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
    this.globe.replaceChildren(
      buildForm(
        settings,
        fields,
        () => {
          if (app.globe) app.globe.applySettings(settings);
          else app.pendingGlobe = settings;
          app.autosave.schedule();
        },
        () => undefined,
        { defaults: defaultGlobeSettings, id: 'globe' },
      ),
      h(
        'div',
        { class: 'row' },
        h('button', { onclick: () => (app.setView('globe'), app.globe?.resetView()) }, t('Restablecer vista')),
        h('button', { onclick: () => app.exports.globePng() }, ...withIcon('world-download', t('Imagen del globo'))),
      ),
    );
  }
}
