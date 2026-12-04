/** Small helpers and names shared by the interface modules. */
import { h } from '../dom';
import { t } from '../i18n';
import { icon, type IconName } from '../icons';
import type { Item, LayerType } from '../model';

/** Touch is the main input (phones, tablets). */
export const touchFirst = (): boolean => window.matchMedia('(pointer: coarse)').matches;

export const ITEM_ICONS: Record<Item['kind'], IconName> = { label: 'typography', route: 'route', region: 'polygon' };
export const LAYER_ICONS: Record<LayerType, IconName> = { labels: 'typography', routes: 'route', regions: 'polygon' };
export const KIND_NAMES: Record<Item['kind'], string> = { label: t('Nombre'), route: t('Ruta'), region: t('Región') };

/** Largest exported picture side, in pixels. */
export const MAX_EXPORT_WIDTH = 8192;

/** A folding section of a side panel. */
export function panel(title: string, open: boolean, ...children: Array<Node | null>): HTMLDetailsElement {
  return h('details', { class: 'panel', open }, h('summary', { text: title }), h('div', { class: 'panel-body' }, ...children));
}

/** Text compared without case or accents, so "region" finds "Región". */
export function searchKey(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

/** A modal dialog with a title bar and a close button; a click on the dimmed backdrop closes it. */
export function modal(opts: { testid: string; closeTestid: string; title: string; icon: IconName; className?: string }, ...body: Node[]): HTMLDialogElement {
  const d = h('dialog', { class: ['help-dialog', opts.className].filter(Boolean).join(' '), testid: opts.testid, 'aria-label': opts.title });
  const close = h('button', { class: 'icon', testid: opts.closeTestid, title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: () => d.close() }, icon('x', 18));
  d.append(h('div', { class: 'dialog-head' }, h('h2', {}, icon(opts.icon, 20), opts.title), close), h('div', { class: 'dialog-body' }, ...body));
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  return d;
}
