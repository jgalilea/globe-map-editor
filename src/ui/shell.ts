/**
 * The frame of the screen: the layers on the left, the map in the middle, and on the right the
 * properties of the selection and the planet settings, in two tabs. On narrow screens the side
 * panels become drawers over the map.
 */
import { h } from '../dom';
import { t } from '../i18n';
import { icon, withIcon, type IconName } from '../icons';

export type Tab = 'props' | 'planet';
export type Side = 'left' | 'right';

/** The × that closes a drawer (it only shows on narrow screens). */
export function drawerClose(side: Side, close: () => void): HTMLElement {
  return h('button', { class: 'icon drawer-close', testid: `close-${side}`, title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: close }, icon('x', 18));
}

export class Shell {
  readonly element: HTMLElement;
  private readonly left: HTMLElement;
  private readonly right: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly panes: Record<Tab, HTMLElement>;
  /** Narrow screens (phones, tablets in portrait): side panels become drawers. */
  private readonly compactQuery = window.matchMedia('(max-width: 900px)');
  /** When the last drawer opened: the click of the same tap must not close it on the backdrop. */
  private drawerOpenedAt = 0;

  constructor(parts: { layers: HTMLElement[]; viewport: HTMLElement; props: HTMLElement[]; planet: HTMLElement[] }) {
    this.left = h('aside', { class: 'left' }, ...parts.layers);
    const tab = (id: Tab, label: string, name: IconName) =>
      h('button', { class: 'tab', role: 'tab', testid: `tab-${id}`, 'data-tab': id, onclick: () => this.showTab(id) }, ...withIcon(name, label));
    this.tabs = h('div', { class: 'tabs', role: 'tablist' }, tab('props', t('Propiedades'), 'adjustments-horizontal'), tab('planet', t('Planeta'), 'planet'), drawerClose('right', () => this.openDrawer(null)));
    this.panes = {
      props: h('div', { class: 'tab-pane', role: 'tabpanel', 'data-pane': 'props' }, ...parts.props),
      planet: h('div', { class: 'tab-pane', role: 'tabpanel', 'data-pane': 'planet', hidden: true }, ...parts.planet),
    };
    this.right = h('aside', { class: 'right' }, this.tabs, this.panes.props, this.panes.planet);
    const backdrop = h('div', {
      class: 'drawer-backdrop',
      testid: 'drawer-backdrop',
      onclick: () => {
        if (performance.now() - this.drawerOpenedAt > 400) this.openDrawer(null);
      },
    });
    this.element = h('main', {}, this.left, parts.viewport, this.right, backdrop);
    // Back to the wide layout: no drawers.
    this.compactQuery.addEventListener('change', () => this.openDrawer(null));
    this.showTab('props');
  }

  get compact(): boolean {
    return this.compactQuery.matches;
  }

  /** Opens one side panel as a drawer (compact layout), closing the other. */
  openDrawer(side: Side | null): void {
    this.left.classList.toggle('open', side === 'left');
    this.right.classList.toggle('open', side === 'right');
    this.element.classList.toggle('drawer-open', side !== null);
    if (side) this.drawerOpenedAt = performance.now();
  }

  /** Right panel: the selection's properties or the planet settings. */
  showTab(id: Tab): void {
    for (const b of this.tabs.querySelectorAll<HTMLElement>('[role="tab"]')) {
      const on = b.dataset.tab === id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    }
    this.panes.props.hidden = id !== 'props';
    this.panes.planet.hidden = id !== 'planet';
  }

  /** Brings a section of the right panel into view (opening its drawer on a phone). */
  reveal(tab: Tab, section?: HTMLDetailsElement, scroll = false): void {
    this.showTab(tab);
    if (section) section.open = true;
    if (this.compact) this.openDrawer('right');
    if (section && scroll) requestAnimationFrame(() => section.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }
}
