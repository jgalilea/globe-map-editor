/** Tiny DOM helpers. */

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

export type FieldType = 'text' | 'textarea' | 'number' | 'color' | 'checkbox' | 'select' | 'range';

export interface FieldDef<T> {
  key: keyof T & string;
  label: string;
  type: FieldType;
  min?: number;
  max?: number;
  step?: number | 'any';
  options?: Array<[string, string]>;
  testid?: string;
  /** Show value next to range inputs, formatted. */
  format?: (v: number) => string;
  title?: string;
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
): HTMLElement {
  const form = h('div', { class: 'form' });
  const rec = obj as Record<string, unknown>;
  for (const f of fields) {
    const id = `f-${f.testid ?? f.key}-${Math.random().toString(36).slice(2, 7)}`;
    let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    let readout: HTMLElement | null = null;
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
        readout = h('span', { class: 'readout', text: f.format ? f.format(Number(rec[f.key])) : String(rec[f.key]) });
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
      if (readout) readout.textContent = f.format ? f.format(Number(v)) : String(v);
      onInput(f.key, v);
    };
    input.addEventListener('input', apply);
    input.addEventListener('change', () => {
      apply();
      onCommit(f.key);
    });
    const row = h('div', { class: `field field-${f.type}` });
    if (f.type === 'checkbox') row.append(h('label', { for: id }, input, h('span', { text: f.label })));
    else row.append(h('label', { for: id, text: f.label }), input, ...(readout ? [readout] : []));
    form.append(row);
  }
  return form;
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
