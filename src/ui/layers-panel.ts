/**
 * The layer list (left panel): each layer with its visibility, name, order, lock and opacity,
 * and its items; a search box narrows it to the items with a name.
 */
import type { App } from '../app';
import { h } from '../dom';
import { t } from '../i18n';
import { ask } from './confirm';
import { icon } from '../icons';
import { menuButton } from '../menu';
import { LAYER_TYPE_NAMES, findItem, itemName, moveLayer, removeLayer, type Item, type Layer, type LayerType } from '../model';
import { ITEM_ICONS, LAYER_ICONS, searchKey } from './common';
import { drawerClose } from './shell';

export class LayersPanel {
  /** The panel's contents: its head (title, add, search) and the list. */
  readonly elements: HTMLElement[];
  private readonly list = h('div', { class: 'layers', testid: 'layers' });
  private readonly searchBox: HTMLElement;
  /** Text typed in the search box: only the items whose name contains it show. */
  private filter = '';

  constructor(private readonly app: App) {
    const search = h('input', { type: 'search', class: 'layer-search', placeholder: t('Buscar por nombre…'), 'aria-label': t('Buscar por nombre'), testid: 'layer-search', spellcheck: false });
    search.addEventListener('input', () => {
      this.filter = search.value;
      this.refresh();
    });
    // Enter selects everything found and shows it; Esc clears the search.
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const ids = this.filteredItems().map((i) => i.id);
        if (!ids.length) return;
        app.editor.setTool('select');
        app.editor.selectMany(ids);
        app.focusSelection();
      } else if (e.key === 'Escape' && search.value) {
        e.stopPropagation();
        search.value = this.filter = '';
        this.refresh();
      }
    });
    this.searchBox = h('div', { class: 'layer-search-box' }, icon('search', 15), search);
    const addLayer = menuButton(
      [icon('plus', 16), h('span', { class: 'btn-label', text: t('Capa') })],
      (['labels', 'routes', 'regions'] as LayerType[]).map((type) => ({ label: LAYER_TYPE_NAMES[type], icon: LAYER_ICONS[type], testid: `add-layer-${type}`, onSelect: () => void app.addLayer(type) })),
      { testid: 'add-layer', title: t('Añadir una capa'), class: 'small' },
    );
    const head = h(
      'div',
      { class: 'aside-head' },
      h('h2', { text: t('Capas'), title: t('Las capas de arriba se dibujan encima. Los elementos nuevos van a la capa activa si es del tipo adecuado.') }),
      addLayer,
      drawerClose('left', () => app.shell.openDrawer(null)),
      this.searchBox,
    );
    this.elements = [head, this.list];
  }

  /** Items whose name contains the search text (all of them without one). */
  filteredItems(): Item[] {
    const query = searchKey(this.filter);
    return this.app.project.layers.flatMap((l) => l.items).filter((i) => !query || searchKey(itemName(i)).includes(query));
  }

  /** Marks a layer as active without rebuilding the list (that would steal focus from its inputs). */
  setActive(id: string): void {
    this.app.activeLayerId = id;
    for (const el of this.list.querySelectorAll<HTMLElement>('[data-testid="layer"]')) {
      el.classList.toggle('active', el.dataset.layerId === id);
      const opts = el.querySelector<HTMLElement>('.layer-opts');
      if (opts) opts.hidden = el.dataset.layerId !== id;
    }
  }

  refresh(): void {
    const { project } = this.app;
    const query = searchKey(this.filter);
    const matches = (item: Item) => !query || searchKey(itemName(item)).includes(query);
    // The search box only once there is something to look for.
    this.searchBox.hidden = !query && project.layers.every((l) => l.items.length < 2);
    this.list.replaceChildren();
    if (query && !this.filteredItems().length) this.list.append(h('p', { class: 'muted small search-none', testid: 'search-none', text: t('Ningún elemento se llama así.') }));
    for (const layer of [...project.layers].reverse()) {
      // Searching: only the layers with something found.
      if (query && !layer.items.some(matches)) continue;
      this.list.append(this.layerRow(layer, matches));
    }
  }

  private layerRow(layer: Layer, matches: (item: Item) => boolean): HTMLElement {
    const app = this.app;
    const active = layer.id === app.activeLayerId;
    const stop = (fn: () => void) => (e: Event) => {
      e.stopPropagation();
      fn();
    };
    const visible = h('input', { type: 'checkbox', checked: layer.visible, title: t('Mostrar u ocultar la capa'), 'aria-label': t('Mostrar u ocultar la capa'), testid: 'layer-visible' });
    visible.addEventListener('click', (e) => e.stopPropagation());
    visible.addEventListener('change', () => {
      layer.visible = visible.checked;
      app.commit();
    });
    const name = h('input', { type: 'text', value: layer.name, testid: 'layer-name', title: t('Clic para cambiar el nombre de la capa'), spellcheck: false });
    name.addEventListener('change', () => {
      layer.name = name.value.trim() || LAYER_TYPE_NAMES[layer.type];
      name.value = layer.name;
      app.commit();
    });
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') name.blur();
      if (e.key === 'Escape') {
        name.value = layer.name;
        name.blur();
      }
    });
    const head = h(
      'div',
      { class: 'layer-head', onclick: () => this.setActive(layer.id) },
      visible,
      icon(LAYER_ICONS[layer.type], 15),
      name,
      layer.locked ? h('span', { class: 'layer-locked', title: t('Capa bloqueada'), testid: 'layer-locked' }, icon('lock', 13)) : '',
      h('span', { class: 'layer-type', title: `${LAYER_TYPE_NAMES[layer.type]} · ${layer.items.length}`, text: String(layer.items.length) }),
      h(
        'div',
        { class: 'layer-actions' },
        h('button', { class: 'icon ghost', title: t('Subir capa'), 'aria-label': t('Subir capa'), testid: 'layer-up', onclick: stop(() => moveLayer(app.project, layer.id, 1) && app.commit()) }, icon('arrow-up', 14)),
        h('button', { class: 'icon ghost', title: t('Bajar capa'), 'aria-label': t('Bajar capa'), testid: 'layer-down', onclick: stop(() => moveLayer(app.project, layer.id, -1) && app.commit()) }, icon('arrow-down', 14)),
        h('button', {
          class: 'icon ghost danger',
          title: t('Eliminar capa'),
          'aria-label': t('Eliminar capa'),
          testid: 'layer-delete',
          onclick: stop(() => this.deleteLayer(layer)),
        }, icon('trash', 14)),
      ),
    );
    const items = h('ul', { class: 'items' });
    for (const item of [...layer.items].reverse()) {
      if (matches(item)) items.append(this.itemRow(item));
    }
    return h(
      'div',
      { class: `layer${active ? ' active' : ''}${layer.visible ? '' : ' hidden-layer'}`, testid: 'layer', 'data-layer-id': layer.id, 'data-layer-type': layer.type },
      head,
      this.layerOptions(layer, active, stop),
      layer.items.length ? items : null,
    );
  }

  /** Opacity and lock, only for the active layer: one set of controls instead of one per layer. */
  private layerOptions(layer: Layer, active: boolean, stop: (fn: () => void) => (e: Event) => void): HTMLElement {
    const app = this.app;
    const opacity = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: String(layer.opacity), title: t('Opacidad'), testid: 'layer-opacity' });
    const opacityBox = h('input', { type: 'number', class: 'exact', min: 0, max: 100, step: 5, value: String(Math.round(layer.opacity * 100)), title: t('Opacidad (%)'), testid: 'layer-opacity-value' });
    opacity.addEventListener('input', () => {
      layer.opacity = Number(opacity.value);
      opacityBox.value = String(Math.round(layer.opacity * 100));
      app.changed();
    });
    opacity.addEventListener('change', () => app.commit());
    opacityBox.addEventListener('click', (e) => e.stopPropagation());
    const fromBox = (commit: boolean) => {
      const v = Number(opacityBox.value);
      if (opacityBox.value === '' || !Number.isFinite(v)) return;
      layer.opacity = Math.min(1, Math.max(0, v / 100));
      opacity.value = String(layer.opacity);
      if (commit) app.commit();
      else app.changed();
    };
    opacityBox.addEventListener('input', () => fromBox(false));
    opacityBox.addEventListener('change', () => fromBox(true));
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
          const keep = app.editor.selectedIds.filter((id) => !layer.items.some((i) => i.id === id));
          if (keep.length !== app.editor.selectedIds.length) app.editor.selectMany(keep);
        }
        app.commit();
      }),
    }, icon(layer.locked ? 'lock' : 'lock-open', 14));
    return h(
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
          app.commit();
        }),
      }, icon('restore', 14)),
      lock,
    );
  }

  private itemRow(item: Item): HTMLElement {
    const editor = this.app.editor;
    return h('li', {
      class: editor.selectedIds.includes(item.id) ? 'selected' : '',
      testid: 'layer-item',
      title: t('Doble clic: verlo en el mapa'),
      onclick: (e: MouseEvent) => {
        editor.setTool('select');
        if (e.shiftKey || e.ctrlKey || e.metaKey || editor.additive) editor.toggleSelect(item.id);
        else editor.select(item.id);
      },
      ondblclick: () => {
        editor.select(item.id);
        this.app.focusSelection();
      },
    }, icon(ITEM_ICONS[item.kind], 13), itemName(item) || t('(sin nombre)'));
  }

  private async deleteLayer(layer: Layer): Promise<void> {
    const app = this.app;
    if (layer.items.length) {
      const go = await ask({
        title: t('¿Eliminar la capa «{0}»?', layer.name),
        message: layer.items.length === 1 ? t('También se eliminará el elemento que contiene. Se puede deshacer.') : t('También se eliminarán los {0} elementos que contiene. Se puede deshacer.', layer.items.length),
        confirm: t('Eliminar'),
        danger: true,
      });
      if (!go) return;
    }
    removeLayer(app.project, layer.id);
    if (app.editor.selectedId && !findItem(app.project, app.editor.selectedId)) app.editor.select(null);
    if (app.activeLayerId === layer.id) app.activeLayerId = app.project.layers[app.project.layers.length - 1]?.id ?? null;
    app.commit();
    app.props.refresh();
  }
}
