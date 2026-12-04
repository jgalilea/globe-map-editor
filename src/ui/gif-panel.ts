/** Planet tab: an animated GIF of the planet turning, made in the browser. */
import type { App } from '../app';
import { buildForm, download, h, slugify, type FieldDef } from '../dom';
import { createGlobeGif, type GifOptions } from '../gif';
import { gifPlan } from '../gif-plan';
import { t } from '../i18n';
import { ask } from './confirm';
import { withIcon } from '../icons';
import { formatNumber } from '../units';
import { defaultGlobeSettings } from '../views/globe';
import { panel } from './common';

export const DEFAULT_GIF: GifOptions = { size: 400, fps: 20, speed: 30, tilt: 23.5, elevation: 15 };

export class GifPanel {
  private readonly box = h('div', { testid: 'gif' });
  readonly panel = panel(t('Animación GIF'), false, this.box);
  /** The last GIF made (until it is deleted or a new one is made). */
  lastGif: Blob | null = null;

  constructor(private readonly app: App) {}

  /** "Export → Animated GIF…": this section, in view. */
  show(): void {
    this.app.shell.reveal('planet', this.panel, true);
  }

  refresh(): void {
    const app = this.app;
    const o = app.gifOptions;
    const plan = h('div', { class: 'small muted' });
    const updatePlan = () => {
      const p = gifPlan(o.speed, o.fps);
      plan.textContent = t('{0} fotogramas · {1} s por vuelta', p.frames, formatNumber((p.frames * p.delayMs) / 1000, 1));
    };
    updatePlan();
    const fields: FieldDef<GifOptions>[] = [
      { key: 'size', label: t('Tamaño (px)'), type: 'select', options: [['256', '256'], ['400', '400'], ['512', '512'], ['720', '720']], testid: 'gif-size' },
      { key: 'speed', label: t('Velocidad giro'), type: 'range', min: -180, max: 180, step: 5, unit: '°/s', testid: 'gif-speed' },
      { key: 'fps', label: t('Fotogramas/s'), type: 'range', min: 5, max: 30, step: 1, testid: 'gif-fps' },
      { key: 'tilt', label: t('Inclinación eje'), type: 'range', min: -90, max: 90, step: 0.5, unit: '°', testid: 'gif-tilt' },
      { key: 'elevation', label: t('Ángulo cámara'), type: 'range', min: -80, max: 80, step: 1, unit: '°', testid: 'gif-elevation' },
    ];
    const progress = h('progress', { max: 1, value: 0, hidden: true, testid: 'gif-progress' });
    const result = h('div', { testid: 'gif-result' });
    let abort: AbortController | null = null;
    let gifUrl: string | null = null;
    const clearResult = () => {
      if (gifUrl) URL.revokeObjectURL(gifUrl);
      gifUrl = null;
      this.lastGif = null;
      result.replaceChildren();
    };
    const showResult = (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      gifUrl = url;
      result.append(
        h('img', { class: 'gif-preview', src: url, alt: t('Vista previa del GIF'), testid: 'gif-preview' }),
        h(
          'div',
          { class: 'row' },
          h('button', { testid: 'gif-download', onclick: () => download(blob, t('{0}-planeta.gif', slugify(app.project.name))) }, ...withIcon('download', t('Descargar GIF ({0} MB)', formatNumber(blob.size / 1024 / 1024, 1)))),
          h('button', {
            class: 'danger',
            testid: 'gif-delete',
            title: t('Eliminar el GIF generado'),
            onclick: async () => {
              const go = await ask({ title: t('¿Eliminar el GIF?'), message: t('Si no lo has descargado, tendrás que generarlo de nuevo.'), confirm: t('Eliminar'), danger: true });
              if (go) clearResult();
            },
          }, ...withIcon('trash', t('Eliminar'))),
        ),
      );
    };
    // The same button makes it and, while it is being made, cancels it.
    const go = h('button', { class: 'primary', testid: 'gif-create' }, ...withIcon('movie', t('Crear GIF')));
    go.addEventListener('click', async () => {
      if (abort) {
        abort.abort();
        return;
      }
      abort = new AbortController();
      go.replaceChildren(...withIcon('x', t('Cancelar')));
      progress.hidden = false;
      clearResult();
      try {
        const look = app.globe?.settings ?? app.pendingGlobe ?? defaultGlobeSettings();
        const blob = await createGlobeGif(app.composite, look, { ...o, size: Number(o.size) }, (done, total) => {
          progress.max = total;
          progress.value = done;
        }, abort.signal);
        this.lastGif = blob;
        showResult(blob);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') app.toast(t('Error al crear el GIF: {0}', (err as Error).message), true);
      } finally {
        abort = null;
        go.replaceChildren(...withIcon('movie', t('Crear GIF')));
        progress.hidden = true;
      }
    });
    this.box.replaceChildren(
      buildForm(o, fields, (key, v) => {
        if (key === 'size') o.size = Number(v);
        updatePlan();
        app.autosave.schedule();
      }, () => undefined, { defaults: DEFAULT_GIF, id: 'gif' }),
      plan,
      h('div', { class: 'row' }, go),
      progress,
      result,
    );
  }
}
