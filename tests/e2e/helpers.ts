import { expect, type Page } from '@playwright/test';

export async function openApp(page: Page, { tips = false, storageNotice = false } = {}): Promise<string[]> {
  const errors: string[] = [];
  // First-time tips and the "only in this browser" notice would pop up over the map in every
  // test: tips.spec.ts and backup.spec.ts turn them on.
  await page.addInitScript(
    ([tips, storageNotice]) => {
      if (!tips) localStorage.setItem('globe-map-editor-tips', JSON.stringify({ seen: [], off: true }));
      if (!storageNotice) localStorage.setItem('globe-map-editor-storage-told', '1');
    },
    [tips, storageNotice],
  );
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.getByTestId('flat-canvas')).toBeVisible();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  return errors;
}

/** Screen position of a map UV in the flat view. */
export async function flatPoint(page: Page, u: number, v: number): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('flat-view').boundingBox())!;
  const p = await page.evaluate(([u, v]) => {
    const f = (window as any).__app.flat;
    return { x: f.ox + u * f.mapW, y: f.oy + (v * f.mapW) / 2 };
  }, [u, v]);
  return { x: box.x + p.x, y: box.y + p.y };
}

export async function clickMap(page: Page, u: number, v: number): Promise<void> {
  const p = await flatPoint(page, u, v);
  await page.mouse.click(p.x, p.y);
}

export async function drawPath(page: Page, tool: 'route' | 'region' | 'measure', pts: Array<[number, number]>, finish = true) {
  await page.getByTestId(`tool-${tool}`).click();
  for (const [u, v] of pts) await clickMap(page, u, v);
  if (finish) await page.keyboard.press('Enter');
}

export function appState<T>(page: Page, fn: string): Promise<T> {
  return page.evaluate(`(() => { const app = window.__app; return (${fn}); })()`) as Promise<T>;
}

/** RGBA of the composite (globe texture) at a UV. */
export function compositePixel(page: Page, u: number, v: number): Promise<number[]> {
  return page.evaluate(([u, v]) => {
    const c = (window as any).__app.composite as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(Math.floor(u * c.width), Math.floor(v * c.height), 1, 1).data;
    return Array.from(d);
  }, [u, v]);
}

/** A 2:1 test PNG painted in the browser. */
export async function makePng(page: Page, w: number, h: number): Promise<Buffer> {
  const b64 = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#204080';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#40a040';
    ctx.fillRect(w * 0.25, h * 0.25, w * 0.25, h * 0.5);
    return c.toDataURL('image/png').split(',')[1];
  }, [w, h]);
  return Buffer.from(b64, 'base64');
}

export function pngSize(buf: Buffer): { w: number; h: number } {
  expect(buf.subarray(1, 4).toString()).toBe('PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** Top-bar menus and the actions inside each one. */
const MENU_OF: Record<string, string> = {
  'new-project': 'file-menu',
  'open-project': 'file-menu',
  'save-project': 'file-menu',
  'upload-image': 'file-menu',
  'random-planet': 'file-menu',
  versions: 'file-menu',
  'export-map': 'export-menu',
  'export-svg': 'export-menu',
  'export-area': 'export-menu',
  'export-globe': 'export-menu',
  'export-gif': 'export-menu',
};

/** Opens the menu that holds an action and chooses it. */
export async function menuAction(page: Page, id: string): Promise<void> {
  await page.getByTestId(MENU_OF[id]).click();
  await page.getByTestId(id).click();
}

/** Answers the app's confirmation dialog: go ahead, or cancel. Returns its message. */
export async function answer(page: Page, ok: boolean): Promise<string> {
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toBeVisible();
  const message = (await dialog.getByTestId('confirm-message').textContent()) ?? '';
  await dialog.getByTestId(ok ? 'confirm-ok' : 'confirm-cancel').click();
  await expect(dialog).toHaveCount(0);
  return message;
}

/** Shows the right panel's Planet tab and, if given, opens one of its sections. */
export async function planetPanel(page: Page, section?: 'Escala y unidades' | 'Cuadrícula' | 'Título y leyenda' | 'Globo' | 'Animación GIF'): Promise<void> {
  await page.getByTestId('tab-planet').click();
  if (!section) return;
  const summary = page.locator('[data-pane="planet"] summary', { hasText: section });
  if (!(await summary.evaluate((el) => (el.parentElement as HTMLDetailsElement).open))) await summary.click();
}

/** Chooses the interface language from the top-bar menu (the page reloads). */
export async function chooseLanguage(page: Page, lang: 'es' | 'en'): Promise<void> {
  await page.getByTestId('language').click();
  await page.getByTestId(`lang-${lang}`).click();
}
