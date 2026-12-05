/**
 * Properties tab: the form of the selected name, route or region with its live numbers
 * (distance, duration, area), what several selected items share, and the selection actions.
 */
import type { App } from '../app';
import { buildForm, h, type FieldDef } from '../dom';
import { pathLength, polygonArea, uvToLatLon } from '../geo';
import { t } from '../i18n';
import { icon, withIcon } from '../icons';
import {
  KIND_FOR_LAYER,
  LABEL_PRESETS,
  findItem,
  itemName,
  moveItemToLayer,
  newLabel,
  newRegion,
  newRoute,
  type LabelItem,
  type LabelPreset,
  type Marker,
  type RegionItem,
  type RouteItem,
} from '../model';
import { TRAVEL_MODES, formatArea, formatDistance, formatDuration, formatNumber, resolveUnit, travelDays } from '../units';
import { ITEM_ICONS, KIND_NAMES, touchFirst } from './common';
import { fontControl, markerControl } from './controls';

const DASHES: Array<[string, string]> = [
  ['solid', t('Continuo')],
  ['dashed', t('Discontinuo')],
  ['dotted', t('Punteado')],
];

export class PropsPanel {
  private readonly box = h('div', { testid: 'props' });
  /** Distance, duration or area of the selected item (updated while it is edited). */
  private info: HTMLElement | null = null;

  constructor(private readonly app: App) {}

  /** The tab's contents: the properties, then the measuring section. */
  get elements(): HTMLElement[] {
    return [this.box, this.app.measure.section];
  }

  refresh(): void {
    const app = this.app;
    const box = this.box;
    box.replaceChildren();
    this.info = null;
    const found = app.editor.selectedId ? findItem(app.project, app.editor.selectedId) : null;
    if (!found) box.append(this.empty());
    else if (app.editor.selectedIds.length > 1) box.append(this.multiForm());
    else {
      const { item, layer } = found;
      const live = () => app.changed();
      box.append(h('div', { class: 'props-title' }, icon(ITEM_ICONS[item.kind], 16), h('span', { text: KIND_NAMES[item.kind] }), this.deselectButton()));
      if (layer.locked) box.append(h('p', { class: 'note small', testid: 'locked-note' }, icon('lock', 13), ' ', t('Su capa está bloqueada: se edita aquí, pero no se puede mover en el mapa.')));
      if (item.kind === 'label') box.append(this.labelForm(item, live));
      else if (item.kind === 'route') box.append(this.routeForm(item, live));
      else box.append(this.regionForm(item, live, /contin/i.test(layer.name)));
      this.info = h('div', { class: 'info', testid: 'item-info' });
      box.append(this.info);
      this.refreshInfo();
      const move = h('select', { testid: 'item-layer' });
      for (const l of app.project.layers.filter((l) => KIND_FOR_LAYER[l.type] === item.kind)) move.append(h('option', { value: l.id, text: l.name }));
      move.value = layer.id;
      move.addEventListener('change', () => {
        moveItemToLayer(app.project, item.id, move.value);
        app.activeLayerId = move.value;
        app.commit();
      });
      box.append(h('div', { class: 'field field-select' }, h('label', { text: t('Capa') }), move), this.selectionActions());
    }
    this.refreshPane();
  }

  /** The measuring section shows while measuring; the "nothing selected" note only when there is nothing else. */
  refreshPane(): void {
    const measuring = this.app.measure.active;
    this.app.measure.section.hidden = !measuring;
    const empty = this.box.querySelector<HTMLElement>('[data-testid="props-empty"]');
    if (empty) empty.hidden = measuring;
  }

  /** Live numbers (position, distance, duration, area) of the selected item. */
  refreshInfo(): void {
    const box = this.info;
    const item = this.app.editor.selected;
    if (!box || !item) return;
    const R = this.app.project.settings.radiusKm;
    const unit = resolveUnit(this.app.project.settings);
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

  private empty(): HTMLElement {
    const clip = this.app.editor.clipboard;
    // With a finger there is no Shift, and on a phone the tools are at the bottom.
    const touch = touchFirst();
    return h(
      'div',
      { class: 'empty', testid: 'props-empty' },
      icon('click', 28),
      h('p', { class: 'empty-title', text: t('Nada seleccionado') }),
      h('p', { class: 'muted', text: touch ? t('Toca un nombre, una ruta o una región del mapa, o la lista de capas, para editarlo.') : t('Haz clic en un nombre, una ruta o una región del mapa, o en la lista de capas, para editarlo.') }),
      h('p', { class: 'muted', text: t('Para crear, elige Nombre, Ruta, Región o Varita en la barra de herramientas.') }),
      h('p', { class: 'muted', text: touch ? t('Para seleccionar varios, toca uno y pulsa «Seleccionar varios».') : t('Mayús+clic o Mayús+arrastrar selecciona varios.') }),
      clip ? h('button', { testid: 'paste', onclick: () => this.app.paste() }, ...withIcon('clipboard', clip.items.length === 1 ? t('Pegar') : t('Pegar ({0})', clip.items.length))) : '',
    );
  }

  private deselectButton(): HTMLElement {
    return h('button', { class: 'icon ghost', title: t('Deseleccionar'), 'aria-label': t('Deseleccionar'), testid: 'deselect', onclick: () => this.app.editor.select(null) }, icon('x', 16));
  }

  /** Duplicate, copy, show, copy and paste the style, "select several" (taps add on touch), delete. */
  private selectionActions(): HTMLElement {
    const app = this.app;
    const editor = app.editor;
    const clip = app.styleClip;
    const multi = h('button', {
      class: `icon${editor.additive ? ' active' : ''}`,
      title: t('Seleccionar varios: cada toque añade o quita un elemento, y arrastrar en un hueco dibuja un rectángulo (con ratón, Mayús)'),
      'aria-label': t('Seleccionar varios'),
      'aria-pressed': String(editor.additive),
      testid: 'multi-select',
      onclick: () => {
        editor.additive = !editor.additive;
        this.refresh();
      },
    }, icon('select-all', 16));
    return h(
      'div',
      { class: 'row actions-row' },
      h('button', { testid: 'duplicate-item', title: t('Duplicar (Ctrl+D)'), onclick: () => editor.duplicateSelection() }, ...withIcon('copy-plus', t('Duplicar'))),
      h('button', { class: 'icon', testid: 'copy-item', title: t('Copiar (Ctrl+C)'), 'aria-label': t('Copiar'), onclick: () => app.copySelection() }, icon('copy', 16)),
      h('button', { class: 'icon', testid: 'focus-item', title: t('Verlo en el mapa (F)'), 'aria-label': t('Verlo en el mapa'), onclick: () => app.focusSelection() }, icon('focus-centered', 16)),
      editor.selectedIds.length === 1
        ? h('button', { class: 'icon', testid: 'copy-style', title: t('Copiar estilo (Ctrl+Alt+C): colores, tamaños, fuente, símbolo y línea, para dárselos a otros'), 'aria-label': t('Copiar estilo'), onclick: () => app.copyStyle() }, icon('brush', 16))
        : '',
      clip && editor.selectedItems.some((i) => i.kind === clip.kind)
        ? h('button', { class: 'icon', testid: 'paste-style', title: t('Pegar estilo (Ctrl+Alt+V)'), 'aria-label': t('Pegar estilo'), onclick: () => app.pasteStyle() }, icon('paint', 16))
        : '',
      multi,
      h('button', { class: 'danger', testid: 'delete-item', onclick: () => editor.deleteSelected() }, ...withIcon('trash', t('Eliminar'))),
    );
  }

  /** Several items selected: what they share (colour, layer) and the actions. */
  private multiForm(): HTMLElement {
    const app = this.app;
    const items = app.editor.selectedItems;
    const box = h('div', { class: 'multi', testid: 'multi-props' });
    box.append(
      h('div', { class: 'props-title' }, icon('select-all', 16), h('span', { text: t('{0} elementos', items.length) }), this.deselectButton()),
      h('ul', { class: 'items multi-list' }, ...items.map((i) => h('li', { testid: 'multi-item' }, icon(ITEM_ICONS[i.kind], 13), itemName(i) || t('(sin nombre)')))),
    );
    // One colour for all: a name's text, a route's line, a region's fill and border.
    const first = items[0];
    const color = h('input', { type: 'color', value: first.kind === 'region' ? first.fill : first.color, testid: 'multi-color' });
    const paint = (commit: boolean) => {
      for (const i of items) {
        if (i.kind === 'region') {
          i.fill = color.value;
          i.stroke = color.value;
        } else i.color = color.value;
      }
      if (commit) app.commit();
      else app.changed();
    };
    color.addEventListener('input', () => paint(false));
    color.addEventListener('change', () => paint(true));
    box.append(h('div', { class: 'field' }, h('label', { text: t('Color de todos') }), color));
    // The same kind: they can go to another layer together.
    const compatible = app.project.layers.filter((l) => KIND_FOR_LAYER[l.type] === first.kind);
    if (items.every((i) => i.kind === first.kind) && compatible.length > 1) {
      const move = h('select', { testid: 'multi-layer' });
      move.append(h('option', { value: '', text: t('Mover a…') }));
      for (const l of compatible) move.append(h('option', { value: l.id, text: l.name }));
      move.addEventListener('change', () => {
        if (!move.value) return;
        for (const i of items) moveItemToLayer(app.project, i.id, move.value);
        app.activeLayerId = move.value;
        app.commit();
      });
      box.append(h('div', { class: 'field field-select' }, h('label', { text: t('Capa') }), move));
    }
    box.append(this.selectionActions(), h('p', { class: 'muted small', text: t('Arrastra cualquiera de ellos en el mapa para moverlos juntos.') }));
    return box;
  }

  private commitForm = () => this.app.commit();

  private font = (value: unknown, set: (value: unknown, commit: boolean) => void) => fontControl(String(value), set, () => this.app.renderCompositeNow());

  private labelForm(item: LabelItem, live: () => void): HTMLElement {
    const fields: FieldDef<LabelItem>[] = [
      { key: 'text', label: t('Texto'), type: 'text', testid: 'label-text' },
      { key: 'font', label: t('Fuente'), type: 'custom', custom: this.font },
      { key: 'size', label: t('Tamaño'), type: 'range', min: 6, max: 140, step: 1, testid: 'label-size' },
      { key: 'color', label: t('Color'), type: 'color', testid: 'label-color' },
      { key: 'halo', label: t('Contorno'), type: 'color' },
      { key: 'spacing', label: t('Espaciado'), type: 'range', min: 0, max: 40, step: 1 },
      { key: 'rotation', label: t('Rotación'), type: 'range', min: -90, max: 90, step: 1, unit: '°' },
      { key: 'curve', label: t('Curva'), type: 'range', min: -100, max: 100, step: 1, unit: '%', testid: 'label-curve', title: t('Doblar el nombre en arco: positivo hacia arriba, negativo hacia abajo') },
      { key: 'marker', label: t('Símbolo'), type: 'custom', custom: (value, set) => markerControl(value as Marker, set) },
      { key: 'bold', label: t('Negrita'), type: 'checkbox' },
      { key: 'italic', label: t('Cursiva'), type: 'checkbox' },
      { key: 'uppercase', label: t('Mayúsculas'), type: 'checkbox' },
    ];
    const presets = h(
      'div',
      { class: 'presets' },
      ...Object.entries(LABEL_PRESETS).map(([id, p]) =>
        h('button', {
          class: 'small',
          onclick: () => {
            Object.assign(item, p.props, { preset: id as LabelPreset });
            this.app.commit();
            this.refresh();
          },
        }, p.name),
      ),
    );
    const { text: _text, ...defaults } = newLabel(0, 0, '', item.preset);
    return h('div', {}, buildForm(item, fields, live, this.commitForm, { defaults, id: 'label' }), h('div', { class: 'row muted small', text: t('Estilos rápidos:') }), presets);
  }

  private routeForm(item: RouteItem, live: () => void): HTMLElement {
    const fields: FieldDef<RouteItem>[] = [
      { key: 'name', label: t('Nombre'), type: 'text', testid: 'route-name' },
      { key: 'color', label: t('Color'), type: 'color' },
      { key: 'width', label: t('Grosor'), type: 'range', min: 1, max: 14, step: 0.5 },
      { key: 'dash', label: t('Trazo'), type: 'select', options: DASHES },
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
        // A travel mode sets its speed; typing a speed makes it a custom mode.
        if (key === 'mode') {
          const mode = TRAVEL_MODES.find((m) => m.id === value);
          if (mode && mode.id !== 'custom') item.kmPerDay = mode.kmPerDay;
        }
        if (key === 'kmPerDay') item.mode = 'custom';
        live();
      },
      (key) => {
        this.app.commit();
        if (key === 'mode' || key === 'kmPerDay') this.refresh();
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
      { key: 'dash', label: t('Trazo'), type: 'select', options: DASHES },
      { key: 'smooth', label: t('Bordes suaves'), type: 'checkbox' },
      { key: 'font', label: t('Fuente'), type: 'custom', custom: this.font },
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
        this.app.commit();
      },
    }, t('Centrar nombre'));
    return h(
      'div',
      {},
      buildForm(item, fields, live, this.commitForm, { defaults: () => newRegion([], '', continent), id: 'region' }),
      h('div', { class: 'row muted small' }, h('span', { text: t('Arrastra el nombre en el mapa para moverlo.') }), centre),
    );
  }
}
