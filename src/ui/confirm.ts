/**
 * Asking before something that throws work away: the app's own dialog, in its look and
 * language, instead of the browser's confirm() box.
 */
import { h } from '../dom';
import { t } from '../i18n';
import { icon, type IconName } from '../icons';

export interface AskOptions {
  title: string;
  message: string;
  /** The button that goes ahead ("Eliminar", "Abrir proyecto"…). */
  confirm: string;
  /** It deletes or replaces something: red button, and Cancel has the focus. */
  danger?: boolean;
  icon?: IconName;
}

/**
 * Shows the question and resolves true if the user goes ahead, false if they cancel (the
 * Cancel button, Esc or a click outside). The answer is given inside the click, so what
 * follows may still open a file picker.
 */
export function ask(opts: AskOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const d = h('dialog', { class: 'help-dialog confirm-dialog', testid: 'confirm-dialog', role: 'alertdialog', 'aria-label': opts.title });
    const cancel = h('button', { testid: 'confirm-cancel', onclick: () => d.close() }, t('Cancelar'));
    const ok = h('button', {
      class: opts.danger ? 'danger-solid' : 'primary',
      testid: 'confirm-ok',
      onclick: () => {
        answer = true;
        d.close();
      },
    }, opts.confirm);
    d.append(
      h(
        'div',
        { class: 'confirm-body' },
        h('div', { class: `confirm-icon${opts.danger ? ' danger' : ''}` }, icon(opts.icon ?? (opts.danger ? 'alert-triangle' : 'help'), 22)),
        h('div', {}, h('h2', { text: opts.title }), h('p', { class: 'muted', testid: 'confirm-message', text: opts.message })),
      ),
      h('div', { class: 'confirm-actions' }, cancel, ok),
    );
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close();
    });
    // Esc closes it as a cancel; either way the answer is given once, then it goes away.
    d.addEventListener('close', () => {
      d.remove();
      resolve(answer);
    });
    document.body.append(d);
    d.showModal();
    (opts.danger ? cancel : ok).focus();
  });
}
