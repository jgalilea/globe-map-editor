/**
 * Colour picker that opens inside the page. The browser's own picker for <input type="color">
 * is a separate box the page cannot move, and near the edge of the window it was cut off. A
 * click on any colour input opens this one instead, placed where it fits. The input keeps
 * holding the value and gets the usual `input` (while choosing) and `change` (choice made)
 * events, so the forms work as before.
 */
import { h } from './dom';
import { t } from './i18n';
import { icon } from './icons';

type HSV = { h: number; s: number; v: number };

/** Quick colours: a few map-friendly ones plus black and white. */
const SWATCHES = [
  '#ffffff', '#c9d1dc', '#6b7686', '#000000', '#d94841', '#f08c2e', '#f2c94c', '#c9a227',
  '#6b4f12', '#4caf50', '#1f7a4d', '#2ec4b6', '#2e7dd7', '#1b4f8f', '#7b5cd6', '#d65db1',
];

const RECENT_KEY = 'globe-map-editor-recent-colors';
const RECENT_MAX = 8;

/** The last colours chosen in the picker, newest first (kept in this browser). */
export function recentColors(): string[] {
  try {
    const list = JSON.parse(globalThis.localStorage?.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((c): c is string => typeof c === 'string' && parseHex(c) === c).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberColor(color: string): void {
  const c = parseHex(color);
  if (!c) return;
  try {
    globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify([c, ...recentColors().filter((x) => x !== c)].slice(0, RECENT_MAX)));
  } catch {
    // Storage full or blocked: the picker works without it.
  }
}

export function hexToHsv(hex: string): HSV {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hue = 0;
  if (d) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return { h: hue, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h: hue, s, v }: HSV): string {
  const f = (k: number) => {
    const x = (k + hue / 60) % 6;
    return v - v * s * Math.max(0, Math.min(x, 4 - x, 1));
  };
  return `#${[f(5), f(3), f(1)].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** A 6-digit hex colour from what was typed ("#abc", "AABBCC"…), or null. */
export function parseHex(text: string): string | null {
  const s = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) return `#${[...s].map((c) => c + c).join('')}`.toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(s)) return `#${s}`.toLowerCase();
  return null;
}

let current: { close: (commit: boolean) => void } | null = null;

/** Opens the picker for a colour input. */
export function openColorPicker(input: HTMLInputElement): void {
  current?.close(true);
  let hsv = hexToHsv(input.value);
  const start = input.value;
  let changed = false;

  const area = h('div', { class: 'cp-area', testid: 'color-area' });
  const areaThumb = h('div', { class: 'cp-thumb' });
  area.append(areaThumb);
  const hue = h('div', { class: 'cp-hue', testid: 'color-hue' });
  const hueThumb = h('div', { class: 'cp-thumb' });
  hue.append(hueThumb);
  const preview = h('span', { class: 'cp-preview' });
  const hex = h('input', { class: 'cp-hex', testid: 'color-hex', spellcheck: false, maxlength: 7, 'aria-label': t('Código del color') });
  const swatches = h('div', { class: 'cp-swatches' });
  const tools = h('div', { class: 'cp-row' });
  const hasDropper = 'EyeDropper' in window;
  if (hasDropper) {
    tools.append(
      h('button', {
        class: 'icon',
        type: 'button',
        title: t('Tomar un color de la pantalla'),
        'aria-label': t('Tomar un color de la pantalla'),
        onclick: async () => {
          try {
            const res = await new (window as unknown as { EyeDropper: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper().open();
            const c = parseHex(res.sRGBHex);
            if (c) set(hexToHsv(c), true);
          } catch {
            // Cancelled with Esc.
          }
        },
      }, icon('color-picker', 16)),
    );
  }
  tools.append(preview, hex);
  const recent = recentColors();
  const recentRow = recent.length
    ? h(
        'div',
        { class: 'cp-recent', testid: 'color-recent' },
        h('span', { class: 'cp-label', text: t('Recientes') }),
        h('div', { class: 'cp-swatches' }, ...recent.map((c) => h('button', { class: 'cp-swatch', type: 'button', title: c, 'aria-label': c, style: `background:${c}`, testid: 'recent-swatch', onclick: () => set(hexToHsv(c), true) }))),
      )
    : '';
  const box = h('div', { class: 'color-picker', testid: 'color-picker', role: 'dialog', 'aria-label': t('Elegir color') }, area, hue, tools, recentRow, swatches);

  const paint = (typing = false) => {
    const color = hsvToHex(hsv);
    area.style.backgroundColor = hsvToHex({ h: hsv.h, s: 1, v: 1 });
    areaThumb.style.left = `${hsv.s * 100}%`;
    areaThumb.style.top = `${(1 - hsv.v) * 100}%`;
    hueThumb.style.left = `${(hsv.h / 360) * 100}%`;
    preview.style.background = color;
    if (!typing) hex.value = color;
  };
  /** New colour: `input` now, and `change` too when the choice is finished. */
  const set = (next: HSV, commit: boolean, typing = false) => {
    hsv = next;
    paint(typing);
    const color = hsvToHex(hsv);
    if (input.value !== color) {
      input.value = color;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      changed = true;
    }
    if (commit && changed) {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      changed = false;
    }
  };

  for (const c of SWATCHES) {
    swatches.append(h('button', { class: 'cp-swatch', type: 'button', title: c, 'aria-label': c, style: `background:${c}`, onclick: () => set(hexToHsv(c), true) }));
  }

  /** Dragging in the square or along the hue bar; released = choice made. */
  const drag = (el: HTMLElement, at: (x: number, y: number) => HSV) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const r = el.getBoundingClientRect();
        set(at(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))), false);
      };
      move(e);
      const up = () => {
        el.removeEventListener('pointermove', move);
        set(hsv, true);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up, { once: true });
      el.addEventListener('pointercancel', up, { once: true });
    });
  };
  drag(area, (x, y) => ({ h: hsv.h, s: x, v: 1 - y }));
  drag(hue, (x) => ({ ...hsv, h: Math.min(359.9, x * 360) }));

  hex.addEventListener('input', () => {
    const c = parseHex(hex.value);
    if (c) set(hexToHsv(c), false, true);
  });
  hex.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    // Otherwise the same key press would reach the colour box (focused again) and reopen it.
    e.preventDefault();
    close(true);
  });
  hex.addEventListener('blur', () => {
    hex.value = hsvToHex(hsv);
  });

  const place = () => {
    const r = input.getBoundingClientRect();
    const w = box.offsetWidth;
    const bh = box.offsetHeight;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    // Below the input, or above it when there is no room below.
    const below = r.bottom + 6;
    const top = below + bh <= window.innerHeight - 8 ? below : Math.max(8, r.top - bh - 6);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  };
  const outside = (e: Event) => {
    if (!box.contains(e.target as Node) && e.target !== input) close(true);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    // Esc gives up: back to the colour it had.
    set(hexToHsv(start), true);
    close(false);
  };
  const close = (commit: boolean) => {
    if (current?.close !== close) return;
    current = null;
    if (commit) set(hsv, true);
    // A colour that stayed (not given up with Esc) is offered again next time.
    if (commit && input.value !== start) rememberColor(input.value);
    box.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keys, true);
    window.removeEventListener('resize', place);
    input.setAttribute('aria-expanded', 'false');
    input.focus({ preventScroll: true });
  };
  current = { close };

  document.body.append(box);
  paint();
  place();
  input.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', keys, true);
  window.addEventListener('resize', place);
  hex.focus({ preventScroll: true });
  hex.select();
}

/** Every colour input of the page opens this picker instead of the browser's. */
export function installColorPicker(): void {
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || el.type !== 'color' || el.disabled) return;
      e.preventDefault();
      if (el.getAttribute('aria-expanded') === 'true') current?.close(true);
      else openColorPicker(el);
    },
    true,
  );
}
