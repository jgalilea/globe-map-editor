/**
 * Tips that show each once, the first time something they are about comes up (the magnet when
 * drawing, the curve when a name is selected…). Never more than one at a time, a few minutes
 * apart, gone by themselves; one click turns them off for good. Remembered in this browser.
 */
import { h } from './dom';
import { t } from './i18n';
import { icon } from './icons';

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
    this.lastShown = performance.now();
    const close = h('button', { class: 'icon ghost', testid: 'tip-close', title: t('Entendido'), 'aria-label': t('Entendido'), onclick: () => this.hide() }, icon('x', 14));
    const off = h('button', { class: 'link', testid: 'tips-off', onclick: () => this.turnOff() }, t('No más consejos'));
    this.element.dataset.tip = id;
    this.element.replaceChildren(icon('bulb', 16), h('div', { class: 'tip-body' }, h('span', { text }), off), close);
    this.element.hidden = false;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), SHOW_MS);
    return true;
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
