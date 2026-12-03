/** Tiny DOM helpers. */
import { t } from './i18n';
import { icon } from './icons';

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'testid') el.dataset.testid = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export type FieldType = 'text' | 'textarea' | 'number' | 'color' | 'checkbox' | 'select' | 'range' | 'custom';

/** A control built by the caller, for `type: 'custom'` fields. */
export interface CustomControl {
  element: HTMLElement;
  /** Shows a new value (after a reset). */
  update(value: unknown): void;
}

export interface FieldDef<T> {
  key: keyof T & string;
  label: string;
  type: FieldType;
  min?: number;
  max?: number;
  step?: number | 'any';
  options?: Array<[string, string]>;
  testid?: string;
  /** Unit shown after the numeric box of a range (e.g. "°", "px"). */
  unit?: string;
  title?: string;
  /** Builds the control of a `custom` field; `set` stores a value (commit = finished edit). */
  custom?: (value: unknown, set: (value: unknown, commit: boolean) => void) => CustomControl;
}

/**
 * Builds labelled inputs bound to `obj`. `onInput` fires on every change (live preview);
 * `onCommit` when the edit is finished (blur/enter/release), to record undo history.
 */
export function buildForm<T extends object>(
  obj: T,
  fields: FieldDef<T>[],
  onInput: (key: keyof T & string, value: unknown) => void,
  onCommit: (key: keyof T & string) => void,
  opts: FormOptions<T> = {},
): HTMLElement {
  const form = h('div', { class: 'form' });
  const rec = obj as Record<string, unknown>;
  const defaults = (typeof opts.defaults === 'function' ? opts.defaults() : opts.defaults) as Record<string, unknown> | undefined;
  /** Per-field refresh from `obj` (after a reset). */
  const syncs: Array<() => void> = [];
  for (const f of fields) {
    const id = `f-${f.testid ?? f.key}-${Math.random().toString(36).slice(2, 7)}`;
    if (f.type === 'custom' && f.custom) {
      form.append(customField(f, rec, defaults, onInput, onCommit));
      continue;
    }
    let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    let readout: HTMLElement | null = null;
    let exact: HTMLInputElement | null = null;
    if (f.type === 'select') {
      input = h('select', { id });
      for (const [value, label] of f.options ?? []) input.append(h('option', { value, text: label }));
      input.value = String(rec[f.key]);
    } else if (f.type === 'textarea') {
      input = h('textarea', { id, rows: 2 });
      input.value = String(rec[f.key] ?? '');
    } else {
      input = h('input', { id, type: f.type });
      if (f.min !== undefined) input.min = String(f.min);
      if (f.max !== undefined) input.max = String(f.max);
      if (f.step !== undefined) input.step = String(f.step);
      if (f.type === 'checkbox') input.checked = !!rec[f.key];
      else input.value = String(rec[f.key] ?? '');
      if (f.type === 'range') {
        // Exact value box next to the slider: type a value or use the arrows / arrow keys.
        exact = h('input', { type: 'number', class: 'exact', value: String(rec[f.key] ?? ''), title: f.label });
        if (f.min !== undefined) exact.min = String(f.min);
        if (f.max !== undefined) exact.max = String(f.max);
        if (f.step !== undefined) exact.step = String(f.step);
        if (f.testid) exact.dataset.testid = `${f.testid}-value`;
        readout = h('span', { class: 'readout' }, exact, f.unit ? h('span', { class: 'unit', text: f.unit }) : null);
      }
    }
    if (f.testid) input.dataset.testid = f.testid;
    if (f.title) input.title = f.title;
    const read = (): unknown => {
      if (input instanceof HTMLInputElement) {
        if (input.type === 'checkbox') return input.checked;
        if (input.type === 'number' || input.type === 'range') return Number(input.value);
      }
      return input.value;
    };
    const apply = () => {
      const v = read();
      if (typeof v === 'number' && !Number.isFinite(v)) return;
      rec[f.key] = v;
      if (exact && document.activeElement !== exact) exact.value = String(v);
      onInput(f.key, v);
    };
    if (exact) {
      const box = exact;
      const fromBox = (commit: boolean) => {
        let v = Number(box.value);
        if (box.value === '' || !Number.isFinite(v)) return;
        if (f.min !== undefined) v = Math.max(f.min, v);
        if (f.max !== undefined) v = Math.min(f.max, v);
        (input as HTMLInputElement).value = String(v);
        rec[f.key] = v;
        onInput(f.key, v);
        if (commit) {
          box.value = String(v);
          onCommit(f.key);
        }
      };
      box.addEventListener('input', () => fromBox(false));
      box.addEventListener('change', () => fromBox(true));
    }
    input.addEventListener('input', apply);
    input.addEventListener('change', () => {
      apply();
      onCommit(f.key);
    });
    const row = h('div', { class: `field field-${f.type}` });
    if (f.type === 'checkbox') row.append(h('label', { for: id }, input, h('span', { text: f.label })));
    else row.append(h('label', { for: id, text: f.label }), input, ...(readout ? [readout] : []));

    // "↺" restores the default value of this field (hidden while it already has it).
    const hasDefault = !!defaults && f.key in defaults && f.type !== 'text' && f.type !== 'textarea';
    let reset: HTMLButtonElement | null = null;
    const sync = () => {
      const v = rec[f.key];
      if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = !!v;
      else input.value = String(v ?? '');
      if (exact) exact.value = String(v ?? '');
      if (reset) reset.classList.toggle('is-default', sameValue(v, defaults![f.key]));
    };
    if (hasDefault) {
      reset = h('button', {
        class: 'icon reset',
        type: 'button',
        title: t('Restablecer valor predeterminado ({0})', formatDefault(defaults![f.key], f)),
        testid: `${f.testid ?? f.key}-reset`,
        onclick: () => {
          rec[f.key] = defaults![f.key];
          sync();
          onInput(f.key, rec[f.key]);
          onCommit(f.key);
        },
      }, icon('restore', 14));
      row.append(reset);
      const markDefault = () => reset!.classList.toggle('is-default', sameValue(rec[f.key], defaults![f.key]));
      input.addEventListener('input', markDefault);
      input.addEventListener('change', markDefault);
      exact?.addEventListener('input', markDefault);
      markDefault();
    }
    syncs.push(sync);
    form.append(row);
  }
  return form;
}

function resetButton(title: string, testid: string, onclick: () => void): HTMLButtonElement {
  return h('button', { class: 'icon reset', type: 'button', title, testid, onclick }, icon('restore', 14));
}

function customField<T>(
  f: FieldDef<T>,
  rec: Record<string, unknown>,
  defaults: Record<string, unknown> | undefined,
  onInput: (key: keyof T & string, value: unknown) => void,
  onCommit: (key: keyof T & string) => void,
): HTMLElement {
  let reset: HTMLButtonElement | null = null;
  const mark = () => reset?.classList.toggle('is-default', sameValue(rec[f.key], defaults![f.key]));
  const control = f.custom!(rec[f.key], (value, commit) => {
    rec[f.key] = value;
    onInput(f.key, value);
    if (commit) onCommit(f.key);
    mark();
  });
  const row = h('div', { class: 'field field-custom' }, h('span', { class: 'field-label', text: f.label }), control.element);
  if (defaults && f.key in defaults) {
    reset = resetButton(t('Restablecer valor predeterminado ({0})', formatDefault(defaults[f.key], f)), `${f.testid ?? f.key}-reset`, () => {
      rec[f.key] = defaults[f.key];
      control.update(rec[f.key]);
      onInput(f.key, rec[f.key]);
      onCommit(f.key);
      mark();
    });
    row.append(reset);
    mark();
  }
  return row;
}

export interface FormOptions<T> {
  /** Default values; fields listed here get a "restore default" button. */
  defaults?: Partial<T> | (() => Partial<T>);
  /** Identifies the form (for tests). */
  id?: string;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  return String(a).toLowerCase() === String(b).toLowerCase();
}

function formatDefault<T>(v: unknown, f: FieldDef<T>): string {
  if (typeof v === 'boolean') return v ? t('activado') : t('desactivado');
  if (f.type === 'select') return f.options?.find(([value]) => value === String(v))?.[1] ?? String(v);
  return `${String(v)}${f.unit && f.unit.length <= 4 ? ' ' + f.unit : ''}`;
}

export function download(blobOrUrl: Blob | string, filename: string): void {
  const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'mapa'
  );
}
