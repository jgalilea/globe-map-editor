/** Keyboard shortcuts (the help lists them). */
import type { App } from '../app';
import { TOOLS } from './toolbar';

export function installKeyboard(app: App): void {
  window.addEventListener('keydown', (e) => onKey(app, e));
}

/** True when the key goes to a text field (and the shortcuts must leave it alone). */
function isTyping(target: HTMLElement | null): boolean {
  if (!target) return false;
  // A colour box, tick box or slider with focus (e.g. after picking a colour) is not typing.
  if (target instanceof HTMLInputElement && ['color', 'checkbox', 'radio', 'range', 'button'].includes(target.type)) return false;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
}

function onKey(app: App, e: KeyboardEvent): void {
  // A dialog is open: its keys (Esc, Tab) are its own.
  if (document.querySelector('dialog[open]')) return;
  const editor = app.editor;
  const target = e.target as HTMLElement;
  const typing = isTyping(target);
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  // Saving and opening work everywhere; undo and redo leave a text field's own to it.
  if (mod && key === 'z' && !typing) {
    e.preventDefault();
    if (e.shiftKey) app.redo();
    else app.undo();
    return;
  }
  if (mod && key === 'y' && !typing) {
    e.preventDefault();
    app.redo();
    return;
  }
  if (mod && key === 's') {
    e.preventDefault();
    app.saveProject();
    return;
  }
  if (mod && key === 'o') {
    e.preventDefault();
    void app.topbar.openProject();
    return;
  }
  if (typing) {
    if (e.key === 'Escape') target.blur();
    return;
  }
  // Ctrl+Alt+C / V: the style (e.code: Alt changes e.key on a Mac).
  if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyC' || e.code === 'KeyV')) {
    e.preventDefault();
    if (e.code === 'KeyC') app.copyStyle();
    else app.pasteStyle();
    return;
  }
  if (mod && !e.altKey && !e.shiftKey) {
    const run: Record<string, () => void> = {
      c: () => app.copySelection(),
      x: () => app.cutSelection(),
      v: () => app.paste(),
      d: () => editor.duplicateSelection(),
      a: () => editor.selectAll(),
    };
    if (run[key]) {
      e.preventDefault();
      if (editor.tool !== 'select' && key !== 'c') editor.setTool('select');
      run[key]();
      return;
    }
  }
  if (mod || e.altKey) return;
  if (key === 'f' && app.focusSelection()) return;
  const tool = TOOLS.find((tl) => tl.key === key);
  if (tool) {
    editor.setTool(tool.id);
    return;
  }
  switch (e.key) {
    case 'Escape':
      editor.escape();
      break;
    case 'Enter':
      // Also when a toolbar button has focus: don't let Enter "click" it as well.
      if (editor.drawing.length) {
        e.preventDefault();
        editor.finishDrawing();
      }
      break;
    case 'Delete':
    case 'Backspace':
      if (editor.deleteSelected()) e.preventDefault();
      break;
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'ArrowUp':
    case 'ArrowDown':
      nudge(app, e, target);
      break;
  }
}

/** The arrows move the selection by a pixel (ten with Shift). */
function nudge(app: App, e: KeyboardEvent, target: HTMLElement): void {
  // Sliders, radio buttons and menus use the arrows themselves.
  if (app.editor.drawing.length || e.defaultPrevented || (target instanceof HTMLInputElement && (target.type === 'range' || target.type === 'radio'))) return;
  if (target.closest?.('[role="menu"]')) return;
  const step = e.shiftKey ? 10 : 1;
  const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
  const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
  if (app.editor.nudge(app.activeView(), dx, dy)) e.preventDefault();
}
