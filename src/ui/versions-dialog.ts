/** "File → Saved versions…": named copies of the map in this browser, to go back to. */
import type { App } from '../app';
import { h } from '../dom';
import { langTag, t } from '../i18n';
import { ask } from './confirm';
import { icon, withIcon } from '../icons';
import { parseProject } from '../model';
import { deleteVersion, listVersions, loadVersion, renameVersion, saveVersion, type VersionData, type VersionInfo } from '../versions';
import { modal, touchFirst } from './common';

export class VersionsDialog {
  readonly element: HTMLDialogElement;
  private readonly name = h('input', { type: 'text', testid: 'version-name', maxlength: 120, placeholder: t('Nombre, p. ej. «antes de rehacer el sur»'), spellcheck: false });
  private readonly list = h('div', { class: 'version-list', testid: 'version-list' });

  constructor(private readonly app: App) {
    const form = h('form', { class: 'version-form' }, this.name, h('button', { class: 'primary', testid: 'version-save' }, ...withIcon('device-floppy', t('Guardar versión'))));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.save(this.name.value);
      this.name.value = '';
    });
    this.element = modal(
      { testid: 'versions-dialog', closeTestid: 'versions-close', title: t('Versiones guardadas'), icon: 'history', className: 'versions-dialog' },
      h('p', { class: 'muted small', text: t('Copias del mapa guardadas en este navegador. Volver a una no borra nada: lo que tienes ahora se guarda antes como otra versión.') }),
      h('p', { class: 'muted small', text: t('No son una copia de seguridad: si el navegador borra sus datos, se pierden con el resto. Para eso, Archivo → Guardar proyecto.') }),
      form,
      this.list,
    );
  }

  async open(): Promise<void> {
    this.element.showModal();
    // Ready to type a name (not on the close button). On touch screens no keyboard pops up.
    if (!touchFirst()) this.name.focus();
    await this.refresh();
  }

  /** Keeps what is on screen now under a name (the date and time if none is given). */
  async save(name: string): Promise<void> {
    const n = name.trim() || formatDate(Date.now());
    try {
      await saveVersion(n, this.current(), this.itemCount());
      this.app.toast(t('Versión «{0}» guardada.', n));
    } catch (err) {
      this.app.toast(t('No se pudo guardar la versión ({0}).', (err as Error).message), true);
    }
    await this.refresh();
  }

  /** Goes back to a version, after keeping what is on screen as another one. */
  async restore(v: VersionInfo): Promise<void> {
    const app = this.app;
    try {
      const data = await loadVersion(v);
      // What is on screen now is kept, so going back is never a loss.
      await saveVersion(t('Antes de volver a «{0}»', v.name), this.current(), this.itemCount());
      await app.applyProjectFile({ app: 'globe-map-editor', project: parseProject(data.project), image: data.image, seed: data.seed });
      app.autosave.schedule(true);
      app.toast(t('Has vuelto a «{0}». Lo anterior está en las versiones guardadas.', v.name));
    } catch (err) {
      app.toast(t('No se pudo abrir la versión ({0}).', (err as Error).message), true);
    }
    await this.refresh();
  }

  async remove(v: VersionInfo): Promise<void> {
    const go = await ask({ title: t('¿Eliminar la versión «{0}»?', v.name), message: t('Esta copia guardada se borrará y no se puede deshacer.'), confirm: t('Eliminar'), danger: true });
    if (!go) return;
    await deleteVersion(v.id);
    await this.refresh();
  }

  private current(): VersionData {
    return { project: this.app.snapshot(), image: this.app.baseImageDataUrl, seed: this.app.seed };
  }

  private itemCount(): number {
    return this.app.project.layers.reduce((n, l) => n + l.items.length, 0);
  }

  private async refresh(): Promise<void> {
    let versions: VersionInfo[];
    try {
      versions = await listVersions();
    } catch (err) {
      this.list.replaceChildren(h('p', { class: 'muted small', text: t('No se pueden leer las versiones guardadas ({0}).', (err as Error).message) }));
      return;
    }
    if (!versions.length) {
      this.list.replaceChildren(h('p', { class: 'muted small', testid: 'versions-empty', text: t('Aún no hay versiones guardadas.') }));
      return;
    }
    this.list.replaceChildren(...versions.map((v) => this.row(v)));
  }

  private row(v: VersionInfo): HTMLElement {
    const name = h('input', { type: 'text', value: v.name, class: 'version-title', testid: 'version-title', 'aria-label': t('Nombre de la versión'), maxlength: 120, spellcheck: false });
    name.addEventListener('change', () => {
      const n = name.value.trim();
      if (!n) name.value = v.name;
      else void renameVersion(v.id, n).then(() => (v.name = n));
    });
    const items = v.items === 1 ? t('1 elemento') : t('{0} elementos', v.items);
    return h(
      'div',
      { class: 'version', testid: 'version' },
      h('div', { class: 'version-main' }, name, h('span', { class: 'muted small', text: `${formatDate(v.savedAt)} · ${items}` })),
      h('button', { testid: 'version-restore', title: t('Volver a esta versión'), onclick: () => void this.restore(v) }, ...withIcon('arrow-back-up', t('Volver'))),
      h('button', { class: 'icon', testid: 'version-delete', title: t('Borrar versión'), 'aria-label': t('Borrar versión'), onclick: () => void this.remove(v) }, icon('trash', 16)),
    );
  }
}

function formatDate(ms: number): string {
  return new Intl.DateTimeFormat(langTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(ms);
}
