/**
 * The tools (select, name, route, region, wand, measure), undo and redo, the options of the
 * tool in use (name type, wand settings, magnet) and the short hint about how to use it.
 */
import type { App } from '../app';
import { h } from '../dom';
import type { Tool } from '../editor';
import { t } from '../i18n';
import { icon, withIcon, type IconName } from '../icons';
import { LABEL_PRESETS, type LabelPreset } from '../model';
import { DEFAULT_WAND } from '../wand';
import { touchFirst } from './common';

export const TOOLS: Array<{ id: Tool; name: string; key: string; icon: IconName }> = [
  { id: 'select', name: t('Seleccionar'), key: 'v', icon: 'pointer' },
  { id: 'label', name: t('Nombre'), key: 't', icon: 'typography' },
  { id: 'route', name: t('Ruta'), key: 'r', icon: 'route' },
  { id: 'region', name: t('Región'), key: 'g', icon: 'polygon' },
  { id: 'wand', name: t('Varita'), key: 'w', icon: 'wand' },
  { id: 'measure', name: t('Medir'), key: 'm', icon: 'ruler-measure' },
];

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

export class Toolbar {
  /** Tools, undo and redo (the middle of the top bar). */
  readonly element: HTMLElement;
  /** Options of the tool in use (over the map). */
  readonly options: HTMLElement;
  /** How to use the tool in use (under the map, fades after a while). */
  readonly hint = h('div', { class: 'hint', testid: 'hint', role: 'status' });

  private readonly tools: HTMLElement;
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly labelOptions: HTMLElement;
  private readonly wandOptions: HTMLElement;
  private readonly snapOptions: HTMLElement;
  private readonly snap: HTMLInputElement;
  private readonly wandInputs: { tolerance: HTMLInputElement; detail: HTMLInputElement; holes: HTMLInputElement };
  private hintTimer = 0;

  constructor(private readonly app: App) {
    const editor = app.editor;
    this.tools = h(
      'div',
      { class: 'segmented tools', role: 'toolbar', 'aria-label': t('Herramientas') },
      ...TOOLS.map((tool) =>
        h('button', {
          class: 'tool',
          testid: `tool-${tool.id}`,
          title: `${tool.name} (${tool.key.toUpperCase()})`,
          'aria-label': tool.name,
          onclick: () => editor.setTool(tool.id),
          'data-tool': tool.id,
        }, ...withIcon(tool.icon, tool.name)),
      ),
    );
    this.undo = h('button', { class: 'icon', title: t('Deshacer (Ctrl+Z)'), 'aria-label': t('Deshacer'), testid: 'undo', onclick: () => app.undo() }, icon('arrow-back-up', 18));
    this.redo = h('button', { class: 'icon', title: t('Rehacer (Ctrl+Y)'), 'aria-label': t('Rehacer'), testid: 'redo', onclick: () => app.redo() }, icon('arrow-forward-up', 18));
    this.element = h('div', { class: 'topbar-center' }, this.tools, h('div', { class: 'segmented history' }, this.undo, this.redo));

    // The name type chosen before clicking on the map.
    const preset = h('select', { testid: 'label-preset', title: t('Tipo de nombre') });
    for (const [id, p] of Object.entries(LABEL_PRESETS)) preset.append(h('option', { value: id, text: p.name }));
    preset.value = editor.labelPreset;
    preset.addEventListener('change', () => (editor.labelPreset = preset.value as LabelPreset));
    this.labelOptions = h('label', { class: 'tool-option', testid: 'label-options' }, h('span', { class: 'muted', text: t('Tipo de nombre') }), preset);

    // Magic wand: colour tolerance, outline simplification, holes.
    const wo = editor.wandOptions;
    const num = (value: number, min: number, max: number, step: number, testid: string, title: string, set: (v: number) => void) => {
      const input = h('input', { type: 'number', min, max, step, value: String(value), testid, title, class: 'exact' });
      input.addEventListener('input', () => {
        const v = Number(input.value);
        if (input.value !== '' && Number.isFinite(v)) set(Math.min(max, Math.max(min, v)));
        app.autosave.schedule();
      });
      return input;
    };
    const holes = h('input', { type: 'checkbox', checked: wo.fillHoles, testid: 'wand-holes' });
    holes.addEventListener('change', () => {
      wo.fillHoles = holes.checked;
      app.autosave.schedule();
    });
    this.wandInputs = {
      tolerance: num(wo.tolerance, 0, 255, 2, 'wand-tolerance', t('Tolerancia de color (0–255)'), (v) => (wo.tolerance = v)),
      detail: num(wo.detail, 0.5, 20, 0.5, 'wand-detail', t('Simplificación (px)'), (v) => (wo.detail = v)),
      holes,
    };
    const wandReset = h('button', {
      class: 'icon ghost reset',
      title: t('Restablecer valores predeterminados (tolerancia {0}, simplificar {1})', DEFAULT_WAND.tolerance, DEFAULT_WAND.detail),
      testid: 'wand-reset',
      onclick: () => {
        Object.assign(wo, DEFAULT_WAND);
        this.syncOptions();
        app.autosave.schedule();
      },
    }, icon('restore', 14));
    this.wandOptions = h(
      'div',
      { class: 'wand-options', testid: 'wand-options' },
      h('label', { class: 'tool-option', title: t('Cuánto puede variar el color dentro de la zona (0–255)') }, h('span', { class: 'muted', text: t('Tolerancia') }), this.wandInputs.tolerance),
      h('label', { class: 'tool-option', title: t('Simplificación del contorno en píxeles: más alto = menos vértices') }, h('span', { class: 'muted', text: t('Simplificar') }), this.wandInputs.detail),
      h('label', { class: 'tool-option check', title: t('Ignorar lagos, textos y huecos dentro de la zona') }, holes, h('span', { text: t('Rellenar huecos') })),
      wandReset,
    );

    // Magnet: points stick to other regions and routes.
    this.snap = h('input', { type: 'checkbox', checked: editor.snapEnabled, testid: 'snap' });
    this.snap.addEventListener('change', () => {
      editor.snapEnabled = this.snap.checked;
      app.autosave.schedule();
    });
    this.snapOptions = h(
      'label',
      { class: 'tool-option check', testid: 'snap-options', title: t('Los puntos se pegan a los vértices y bordes de otras regiones y rutas, y siguen el borde entre dos puntos pegados a él. Alt al hacer clic: sin imán.') },
      this.snap,
      icon('magnet', 15),
      h('span', { text: t('Imán') }),
    );
    this.options = h('div', { class: 'tool-options floating', testid: 'tool-options' }, this.labelOptions, this.wandOptions, this.snapOptions);
  }

  /** Shows the wand and magnet settings (after they were restored or reset). */
  syncOptions(): void {
    const wo = this.app.editor.wandOptions;
    this.wandInputs.tolerance.value = String(wo.tolerance);
    this.wandInputs.detail.value = String(wo.detail);
    this.wandInputs.holes.checked = wo.fillHoles;
    this.snap.checked = this.app.editor.snapEnabled;
  }

  refresh(): void {
    const editor = this.app.editor;
    const tool = editor.tool;
    for (const b of this.tools.querySelectorAll('button')) b.classList.toggle('active', b.dataset.tool === tool);
    this.labelOptions.hidden = tool !== 'label';
    this.wandOptions.hidden = tool !== 'wand';
    this.snapOptions.hidden = tool !== 'route' && tool !== 'region';
    this.options.hidden = tool === 'select' || tool === 'measure' || tool === 'area';
    this.undo.disabled = !this.app.history.canUndo;
    this.redo.disabled = !this.app.history.canRedo;
    const hint = (touchFirst() || editor.coarse ? TOUCH_HINTS : HINTS)[tool];
    if (this.hint.textContent !== hint) {
      this.hint.textContent = hint;
      // The hint shows for a few seconds after choosing a tool, then gets out of the way.
      this.hint.classList.remove('faded');
      clearTimeout(this.hintTimer);
      this.hintTimer = window.setTimeout(() => this.hint.classList.add('faded'), this.app.shell.compact ? 5000 : 8000);
    }
  }
}
