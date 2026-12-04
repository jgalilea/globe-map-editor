/**
 * Tips that show each once, the first time something they are about comes up (the magnet when
 * drawing, the curve when a name is selected…). Never more than one at a time, a few minutes
 * apart, gone by themselves; one click turns them off for good. Remembered in this browser.
 */
import { h } from './dom';
import { t } from './i18n';
import { icon, type IconName } from './icons';

const KEY = 'globe-map-editor-tips';
/** Least time between two tips. */
const GAP_MS = 3 * 60_000;
/** How long one stays if left alone. */
const SHOW_MS = 20_000;

interface TipsState {
  seen: string[];
  off: boolean;
}

function load(): TipsState {
  try {
    const s = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}');
    return { seen: Array.isArray(s.seen) ? s.seen.filter((x: unknown) => typeof x === 'string') : [], off: s.off === true };
  } catch {
    return { seen: [], off: false };
  }
}

export class Tips {
  readonly element = h('div', { class: 'tip', testid: 'tip', role: 'status', hidden: true });
  private state = load();
  private lastShown = -Infinity;
  private timer = 0;

  /** Shows a tip unless it was seen, tips are off, or another was shown a moment ago. */
  offer(id: string, text: string): boolean {
    if (this.state.off || this.state.seen.includes(id)) return false;
    if (!this.element.hidden || performance.now() - this.lastShown < GAP_MS) return false;
    this.state.seen.push(id);
    this.save();
    const off = h('button', { class: 'link', testid: 'tips-off', onclick: () => this.turnOff() }, t('No más consejos'));
    this.show(id, 'bulb', text, off, SHOW_MS);
    return true;
  }

  /**
   * Something the user must know (not a tip): shown whatever the tip settings, over a tip if
   * there is one, and it stays until closed or its action is used.
   */
  notice(id: string, text: string, action?: { label: string; run: () => void }): void {
    const button = action
      ? h('button', {
          class: 'link strong',
          testid: 'notice-action',
          onclick: () => {
            this.hide();
            action.run();
          },
        }, action.label)
      : null;
    this.show(id, 'device-floppy', text, button, 0);
    this.element.classList.add('notice');
  }

  private show(id: string, iconName: IconName, text: string, extra: HTMLElement | null, ms: number): void {
    this.lastShown = performance.now();
    const close = h('button', { class: 'icon ghost', testid: 'tip-close', title: t('Entendido'), 'aria-label': t('Entendido'), onclick: () => this.hide() }, icon('x', 14));
    this.element.dataset.tip = id;
    this.element.classList.remove('notice');
    this.element.replaceChildren(icon(iconName, 16), h('div', { class: 'tip-body' }, h('span', { text }), extra), close);
    this.element.hidden = false;
    clearTimeout(this.timer);
    if (ms) this.timer = window.setTimeout(() => this.hide(), ms);
  }

  hide(): void {
    clearTimeout(this.timer);
    this.element.hidden = true;
  }

  turnOff(): void {
    this.state.off = true;
    this.save();
    this.hide();
  }

  private save(): void {
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      // Blocked storage: tips may come back next time, nothing worse.
    }
  }
}
