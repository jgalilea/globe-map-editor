/** Form controls with their own menus: the font and the symbol of a name. */
import { h, type CustomControl } from '../dom';
import { BASIC_FONTS, GOOGLE_FONT_GROUPS, cleanFamily, googleFamily, googleFontValue, loadGoogleFont } from '../fonts';
import { t } from '../i18n';
import { MARKER_GROUPS, markerSvg } from '../map-icons';
import type { Marker } from '../model';

/**
 * Font menu: basic fonts, a selection of Google Fonts and "another Google font…" where any
 * family name can be typed. Google fonts are downloaded before they are applied; `onLoaded`
 * runs once one has arrived (to redraw the map with it).
 */
export function fontControl(value: string, set: (value: unknown, commit: boolean) => void, onLoaded: () => void, testid = 'label-font'): CustomControl {
  const OTHER = '__other__';
  const select = h('select', { testid });
  const basic = h('optgroup', { label: t('Básicas (sin descarga)') });
  for (const f of BASIC_FONTS) basic.append(h('option', { value: f.value, text: f.name }));
  select.append(basic);
  for (const g of GOOGLE_FONT_GROUPS) {
    const group = h('optgroup', { label: t('Google · {0}', g.name) });
    for (const fam of g.families) group.append(h('option', { value: googleFontValue(fam), text: fam }));
    select.append(group);
  }
  const custom = h('optgroup', { label: t('Google · Otras') });
  custom.append(h('option', { value: OTHER, text: t('Otra de Google Fonts…') }));
  select.append(custom);
  const status = h('div', { class: 'muted small font-status', testid: 'font-status' });
  const nameInput = h('input', { type: 'text', placeholder: t('Nombre exacto, p. ej. Lobster'), testid: 'font-other-name', spellcheck: false, maxLength: 60 });
  const useBtn = h('button', { type: 'button', testid: 'font-other-use' }, t('Usar'));
  const other = h('div', { class: 'row font-other', hidden: true }, nameInput, useBtn);
  let current = value;
  /** Makes sure the menu has an entry for the current value (e.g. a typed Google font). */
  const show = (v: string) => {
    current = v;
    if (![...select.options].some((o) => o.value === v)) {
      const fam = googleFamily(v);
      custom.insertBefore(h('option', { value: v, text: fam ?? v }), custom.lastElementChild);
    }
    select.value = v;
    other.hidden = true;
  };
  const choose = async (v: string) => {
    const fam = googleFamily(v);
    if (!fam) {
      show(v);
      status.textContent = '';
      set(v, true);
      return;
    }
    status.textContent = t('Descargando «{0}» de Google Fonts…', fam);
    const ok = await loadGoogleFont(fam);
    if (!ok) {
      status.textContent = t('No se pudo cargar «{0}». Revisa el nombre (como aparece en fonts.google.com) o la conexión.', fam);
      select.value = current;
      return;
    }
    status.textContent = t('«{0}» viene de Google Fonts; se guarda para usarla sin conexión.', fam);
    show(v);
    set(v, true);
    onLoaded();
  };
  select.addEventListener('change', () => {
    if (select.value === OTHER) {
      other.hidden = false;
      select.value = current;
      nameInput.focus();
      return;
    }
    void choose(select.value);
  });
  const useTyped = () => {
    const fam = cleanFamily(nameInput.value);
    if (!fam) {
      status.textContent = t('Escribe solo letras, números y espacios, como en fonts.google.com.');
      return;
    }
    void choose(googleFontValue(fam));
  };
  useBtn.addEventListener('click', useTyped);
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') useTyped();
    if (e.key === 'Escape') other.hidden = true;
  });
  show(value);
  const fam = googleFamily(value);
  if (fam) status.textContent = t('«{0}» viene de Google Fonts.', fam);
  return { element: h('div', { class: 'font-control' }, select, other, status), update: (v) => {
    show(String(v));
    status.textContent = '';
  } };
}

/**
 * Symbol menu, grouped by theme. Each option shows its icon (browsers with customizable
 * <select>); elsewhere it is a normal menu with the names.
 */
export function markerControl(value: Marker, set: (value: unknown, commit: boolean) => void): CustomControl {
  const select = h('select', { testid: 'label-marker', class: 'marker-select', title: t('Símbolo junto al nombre') });
  // Shows the chosen option's icon and name in the closed menu.
  const button = document.createElement('button');
  button.append(document.createElement('selectedcontent'));
  select.append(button);
  for (const g of MARKER_GROUPS) {
    const group = h('optgroup', { label: g.name });
    for (const m of g.items) {
      const opt = h('option', { value: m.id });
      const tpl = document.createElement('template');
      tpl.innerHTML = markerSvg(m.id);
      const svg = tpl.content.firstElementChild as SVGSVGElement;
      svg.setAttribute('class', 'marker-icon');
      svg.setAttribute('aria-hidden', 'true');
      opt.append(svg, h('span', { text: m.name }));
      group.append(opt);
    }
    select.append(group);
  }
  select.value = value;
  select.addEventListener('change', () => set(select.value, true));
  return { element: select, update: (v) => (select.value = String(v)) };
}
