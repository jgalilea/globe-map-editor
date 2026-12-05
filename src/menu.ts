/**
 * Drop-down menus for the top bar (File, Export…). A plain button that opens a list of
 * actions under it; it closes on a choice, a click outside, Esc or Tab. Arrow keys move
 * between the actions.
 */
import { h } from './dom';
import { icon, type IconName } from './icons';

export interface MenuItem {
  label: string;
  icon?: IconName;
  /** Keyboard shortcut shown on the right (e.g. "Ctrl+S"). */
  hint?: string;
  testid?: string;
  title?: string;
  /** One choice of several (theme, language): shown with a tick when it is the current one. */
  checked?: boolean;
  onSelect: () => void;
}

/** The title of a group of choices. */
export interface MenuHeading {
  heading: string;
}

/** `null` draws a separator. */
export type MenuEntry = MenuItem | MenuHeading | null;

let openMenu: { close: () => void } | null = null;

export function menuButton(content: Array<Node | string>, entries: MenuEntry[] | (() => MenuEntry[]), opts: { testid?: string; title?: string; class?: string } = {}): HTMLButtonElement {
  const button = h('button', { class: `menu-button ${opts.class ?? ''}`.trim(), testid: opts.testid, title: opts.title, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, ...content, icon('chevron-down', 14));
  button.querySelector('svg[data-icon="chevron-down"]')?.classList.add('caret');
  let list: HTMLElement | null = null;

  const close = (refocus = false) => {
    if (!list) return;
    list.remove();
    list = null;
    button.setAttribute('aria-expanded', 'false');
    button.classList.remove('open');
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', reposition);
    if (openMenu?.close === closeHandle) openMenu = null;
    if (refocus) button.focus();
  };
  const closeHandle = () => close();
  const outside = (e: Event) => {
    if (list && !list.contains(e.target as Node) && !button.contains(e.target as Node)) close();
  };
  const reposition = () => {
    if (!list) return;
    const r = button.getBoundingClientRect();
    const w = list.offsetWidth;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    list.style.left = `${left}px`;
    list.style.top = `${r.bottom + 6}px`;
    list.style.maxHeight = `${window.innerHeight - r.bottom - 16}px`;
  };
  const items = () => [...(list?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];

  const open = () => {
    openMenu?.close();
    const all = typeof entries === 'function' ? entries() : entries;
    list = h('div', { class: 'menu', role: 'menu', testid: opts.testid ? `${opts.testid}-list` : undefined });
    for (const entry of all) {
      if (!entry) {
        list.append(h('div', { class: 'menu-sep', role: 'separator' }));
        continue;
      }
      if ('heading' in entry) {
        list.append(h('div', { class: 'menu-heading', role: 'presentation', text: entry.heading }));
        continue;
      }
      const choice = entry.checked !== undefined;
      list.append(
        h('button', {
          role: choice ? 'menuitemradio' : 'menuitem',
          'aria-checked': choice ? String(entry.checked) : undefined,
          testid: entry.testid,
          title: entry.title,
          onclick: () => {
            close();
            entry.onSelect();
          },
        },
        entry.icon ? icon(entry.icon) : h('span', { class: 'menu-icon-space' }),
        h('span', { class: 'menu-label', text: entry.label }),
        entry.hint ? h('kbd', { text: entry.hint }) : null,
        entry.checked ? icon('check', 16) : null),
      );
    }
    list.addEventListener('keydown', (e) => {
      const all = items();
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
        all[next]?.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      } else if (e.key === 'Tab') {
        close();
      }
    });
    document.body.append(list);
    reposition();
    button.setAttribute('aria-expanded', 'true');
    button.classList.add('open');
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', reposition);
    openMenu = { close: closeHandle };
  };

  button.addEventListener('click', () => (list ? close() : open()));
  button.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!list) open();
      items()[0]?.focus();
    } else if (e.key === 'Escape' && list) {
      // Opened with the mouse, the focus is still on the button.
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  return button;
}
