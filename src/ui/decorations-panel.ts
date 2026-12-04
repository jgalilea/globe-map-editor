/**
 * The title and legend boxes: their settings (Planet tab) and dragging them on the flat map.
 * They belong to the picture, not the planet: drawn on the flat map and in the exports only.
 */
import type { App } from '../app';
import { buildForm, h, type FieldDef } from '../dom';
import type { XY } from '../geo';
import { t } from '../i18n';
import { defaultLegend, defaultTitle, type LegendSettings, type TitleSettings } from '../model';
import { decorationBoxes, legendEntries, type Frame } from '../render';
import type { MapView } from '../views/types';
import { panel } from './common';
import { fontControl } from './controls';

export type DecorationId = 'title' | 'legend';

export class DecorationsPanel {
  private readonly box = h('div', { testid: 'decor-settings' });
  readonly panel = panel(t('Título y leyenda'), false, this.box);
  /** The legend entries listed, to rebuild the list only when they change. */
  private shownKeys = '';

  constructor(private readonly app: App) {}

  refresh(): void {
    const app = this.app;
    const st = app.project.settings;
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
        { key: 'font', label: t('Fuente'), type: 'custom', custom: (value, set) => fontControl(String(value), set, () => app.renderCompositeNow(), 'title-font') },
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
        () => this.redraw(),
        (key) => {
          app.commit();
          if (key === 'show') this.refresh();
        },
        { defaults, id },
      );
    this.box.replaceChildren(form(st.title, titleFields, 'title', defaultTitle), form(st.legend, legendFields, 'legend', defaultLegend));
    if (st.legend.show) this.box.append(this.entriesList());
    this.shownKeys = this.legendKeys();
    this.box.append(h('p', { class: 'muted small', text: t('Salen en las imágenes exportadas y sobre el mapa plano, donde se pueden arrastrar.') }));
  }

  /** After a change: new symbols, route styles or region colours change the legend's list. */
  refreshIfEntriesChanged(): void {
    if (this.app.project.settings.legend.show && this.legendKeys() !== this.shownKeys) this.refresh();
  }

  /** The title or legend box under a screen position of the flat map, and its place. */
  at(view: MapView, pos: XY): { id: DecorationId; frame: Frame; x: number; y: number } | null {
    const app = this.app;
    if (view.kind !== 'flat') return null;
    const frame = app.flat.decorationFrame();
    // The legend is drawn last, on top.
    const hit = decorationBoxes(app.compositeCtx, app.project, frame)
      .reverse()
      .find(({ box }) => pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h);
    if (!hit) return null;
    const st = this.settings(hit.id);
    // Its place as stored: where its middle is asked to go, which is where it is unless kept in.
    return { id: hit.id, frame, x: (hit.box.x + hit.box.w / 2 - frame.x) / frame.w || st.x, y: (hit.box.y + hit.box.h / 2 - frame.y) / frame.h || st.y };
  }

  /** Moves a box while it is dragged (the change is recorded when the drag ends). */
  move(id: DecorationId, x: number, y: number): void {
    const st = this.settings(id);
    st.x = x;
    st.y = y;
    this.app.flat.requestRender();
  }

  /** A click on a box: its settings. */
  reveal(): void {
    this.app.shell.reveal('planet', this.panel);
  }

  private settings(id: DecorationId): TitleSettings | LegendSettings {
    return id === 'title' ? this.app.project.settings.title : this.app.project.settings.legend;
  }

  private legendKeys(): string {
    return legendEntries(this.app.project)
      .map((e) => e.key)
      .join('|');
  }

  /** The title and legend live outside the map texture: only the flat view (and exports) change. */
  private redraw(): void {
    this.app.flat.requestRender();
    this.app.autosave.schedule();
  }

  /** The automatic legend entries: show or hide each, and change its text. */
  private entriesList(): HTMLElement {
    const app = this.app;
    const entries = legendEntries(app.project);
    const overrides = app.project.settings.legend.entries;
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
        app.commit();
      });
      const text = h('input', { type: 'text', value: overrides[e.key]?.text ?? '', placeholder: e.auto, testid: 'legend-entry-text', spellcheck: false });
      text.addEventListener('input', () => {
        update({ text: text.value });
        this.redraw();
      });
      text.addEventListener('change', () => app.commit());
      list.append(h('label', { class: 'legend-entry', testid: 'legend-entry', 'data-key': e.key }, visible, text));
    }
    return list;
  }
}
