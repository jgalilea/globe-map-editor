/**
 * The top bar: the world's name, the File and Export menus, uploading a map, the tools (from
 * the toolbar), the theme, the language and the help.
 */
import type { App } from '../app';
import { h } from '../dom';
import { LANGS, getLang, setLang, t, translateDefault, type Lang } from '../i18n';
import { icon, withIcon, type IconName } from '../icons';
import { menuButton } from '../menu';
import { THEMES, getTheme, onThemeChange, setTheme, type Theme } from '../theme';
import { buildHelpDialog } from './help';

export class Topbar {
  readonly element: HTMLElement;
  readonly helpDialog = buildHelpDialog();
  private readonly projectName: HTMLInputElement;
  private readonly imageInput: HTMLInputElement;
  private readonly projectInput: HTMLInputElement;

  constructor(private readonly app: App) {
    this.imageInput = h('input', { type: 'file', accept: 'image/*,.json', hidden: true, testid: 'file-input' });
    this.imageInput.addEventListener('change', async () => {
      const f = this.imageInput.files?.[0];
      this.imageInput.value = '';
      if (f) await app.loadFile(f).catch((e: Error) => app.toast(e.message, true));
    });
    this.projectInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, testid: 'project-input' });
    this.projectInput.addEventListener('change', async () => {
      const f = this.projectInput.files?.[0];
      this.projectInput.value = '';
      if (f) await app.openProjectText(await f.text()).catch((e: Error) => app.toast(e.message, true));
    });

    this.projectName = h('input', { type: 'text', class: 'project-name', value: app.project.name, testid: 'project-name', title: t('Nombre del mundo') });
    this.projectName.addEventListener('change', () => {
      app.project.name = this.projectName.value.trim() || t('Mi mundo');
      app.commit();
    });

    const fileMenu = menuButton(withIcon('file', t('Archivo')), [
      { label: t('Nuevo mapa'), icon: 'file-plus', testid: 'new-project', title: t('Empezar un mapa nuevo'), onSelect: () => void app.newProject() },
      { label: t('Abrir proyecto…'), icon: 'folder-open', hint: 'Ctrl+O', testid: 'open-project', title: t('Abrir proyecto (.json)'), onSelect: () => void this.openProject() },
      { label: t('Guardar proyecto'), icon: 'device-floppy', hint: 'Ctrl+S', testid: 'save-project', title: t('Guardar proyecto (.json)'), onSelect: () => app.saveProject() },
      { label: t('Versiones guardadas…'), icon: 'history', testid: 'versions', title: t('Guardar una copia con nombre del mapa en este navegador, o volver a una'), onSelect: () => void app.versions.open() },
      null,
      { label: t('Subir imagen del mapa…'), icon: 'upload', testid: 'upload-image', title: t('Subir un mapa equirectangular (proporción 2:1)'), onSelect: () => void this.uploadImage() },
      { label: t('Planeta aleatorio'), icon: 'dice-5', testid: 'random-planet', title: t('Generar un planeta aleatorio'), onSelect: () => void app.randomPlanet() },
    ], { testid: 'file-menu', title: t('Archivo') });
    const exports = app.exports;
    const exportMenu = menuButton(withIcon('download', t('Exportar')), [
      { label: t('Imagen del mapa (PNG)'), icon: 'map-down', testid: 'export-map', title: t('Descargar el mapa plano con todas las capas visibles'), onSelect: () => void exports.mapPng() },
      { label: t('Mapa vectorial (SVG)'), icon: 'file-vector', testid: 'export-svg', title: t('Descargar el mapa plano como SVG, para retocarlo en Inkscape o Illustrator: cada capa en su grupo y los textos como texto'), onSelect: () => exports.mapSvg() },
      { label: t('Zona del mapa…'), icon: 'crop', testid: 'export-area', title: t('Elegir un rectángulo del mapa plano y descargar solo esa parte, en PNG o SVG'), onSelect: () => exports.startArea() },
      { label: t('Imagen del globo (PNG)'), icon: 'world-download', testid: 'export-globe', title: t('Descargar la vista actual del globo'), onSelect: () => exports.globePng() },
      { label: t('Animación GIF…'), icon: 'movie', testid: 'export-gif', title: t('Crear un GIF del planeta girando'), onSelect: () => app.gifPanel.show() },
    ], { testid: 'export-menu', title: t('Exportar') });
    const help = h('button', { class: 'icon', testid: 'help', title: t('Ayuda'), 'aria-label': t('Ayuda'), onclick: () => this.helpDialog.showModal() }, icon('help', 20));

    this.element = h(
      'header',
      { class: 'topbar' },
      h(
        'div',
        { class: 'topbar-start' },
        h('div', { class: 'brand', title: 'Globe Map Editor' }, icon('world', 22), h('span', { class: 'brand-name' }, 'Globe Map Editor')),
        this.projectName,
        fileMenu,
        h('button', { class: 'upload', testid: 'upload', onclick: () => void this.uploadImage(), title: t('Subir un mapa equirectangular (proporción 2:1)') }, ...withIcon('upload', t('Subir mapa'))),
        this.imageInput,
        this.projectInput,
      ),
      app.toolbar.element,
      h('div', { class: 'topbar-end' }, exportMenu, this.themeMenu(), this.languageMenu(), help),
    );
  }

  refresh(): void {
    this.projectName.value = this.app.project.name;
  }

  /** "File → Open project…" (Ctrl+O), after asking if there is work it would replace. */
  async openProject(): Promise<void> {
    if (await this.app.confirmReplaceProject()) this.projectInput.click();
  }

  private async uploadImage(): Promise<void> {
    if (await this.app.confirmReplaceImage()) this.imageInput.click();
  }

  /** Light, dark or automatic (the system's) colours. The button shows the current choice. */
  private themeMenu(): HTMLElement {
    const ICON: Record<Theme, IconName> = { auto: 'brightness-auto', light: 'sun', dark: 'moon' };
    const LABEL: Record<Theme, string> = { auto: t('Automático'), light: t('Claro'), dark: t('Oscuro') };
    const button = menuButton(
      [icon(ICON[getTheme()], 18)],
      () => THEMES.map((th) => ({ label: LABEL[th], icon: th === getTheme() ? 'check' : undefined, testid: `theme-${th}`, onSelect: () => setTheme(th) })),
      { testid: 'theme', title: t('Tema: claro, oscuro o automático'), class: 'theme' },
    );
    onThemeChange(() => {
      button.querySelector('svg:not(.caret)')?.replaceWith(icon(ICON[getTheme()], 18));
      this.app.flat.requestRender();
    });
    return button;
  }

  /** Interface language menu. Changing it keeps the work (autosave) and reloads the page. */
  private languageMenu(): HTMLElement {
    const current = getLang();
    return menuButton(
      [icon('language', 18), h('span', { class: 'lang-code', text: current.toUpperCase() })],
      LANGS.map((l) => ({ label: l.name, icon: l.id === current ? 'check' : undefined, testid: `lang-${l.id}`, onSelect: () => void this.changeLanguage(l.id) })),
      { testid: 'language', title: t('Idioma'), class: 'language' },
    );
  }

  private async changeLanguage(lang: Lang): Promise<void> {
    const from = getLang();
    if (lang === from) return;
    // Names still at their default ("Mi mundo", "Rutas"…) follow the language; yours stay.
    const project = this.app.project;
    project.name = translateDefault(project.name, from, lang);
    for (const layer of project.layers) layer.name = translateDefault(layer.name, from, lang);
    setLang(lang);
    await this.app.autosave.saveNow();
    location.reload();
  }
}
