import { expect, test, type Page } from '@playwright/test';
import { appState, flatPoint, openApp } from './helpers';

/** A square "continent" from (0.3, 0.3) to (0.5, 0.5) with a vertex every 0.05, in a locked layer. */
async function continent(page: Page): Promise<string> {
  return page.evaluate(() => {
    const app = (window as any).__app;
    const pts: Array<{ u: number; v: number }> = [];
    const r = (a: number) => Math.round(a * 100) / 100;
    for (let i = 0; i < 4; i++) pts.push({ u: r(0.3 + i * 0.05), v: 0.3 });
    for (let i = 0; i < 4; i++) pts.push({ u: 0.5, v: r(0.3 + i * 0.05) });
    for (let i = 0; i < 4; i++) pts.push({ u: r(0.5 - i * 0.05), v: 0.5 });
    for (let i = 0; i < 4; i++) pts.push({ u: 0.3, v: r(0.5 - i * 0.05) });
    const layer = app.project.layers.find((l: any) => l.type === 'regions');
    const id = 'continent-test';
    layer.items.push({ ...app.project.layers[0].items[0], id, kind: 'region', name: 'C', points: pts, smooth: false, fill: '#888888', fillOpacity: 0.2, stroke: '#000000', strokeWidth: 2, dash: 'solid', showName: false, showArea: false, font: 'Georgia, serif', labelSize: 20, labelColor: '#fff' });
    layer.locked = true;
    app.commit();
    return id;
  });
}

/** Clicks a few screen pixels off a map point (the magnet should pull it back). */
async function clickNear(page: Page, u: number, v: number, opts: { alt?: boolean } = {}): Promise<void> {
  const p = await flatPoint(page, u, v);
  if (opts.alt) await page.keyboard.down('Alt');
  await page.mouse.click(p.x + 3, p.y - 2);
  if (opts.alt) await page.keyboard.up('Alt');
}

const drawing = (page: Page) => appState<Array<{ u: number; v: number }>>(page, 'app.editor.drawing');
const round = (pts: Array<{ u: number; v: number }>) => pts.map((p) => [Math.round(p.u * 1000) / 1000, Math.round(p.v * 1000) / 1000]);

test('el imán pega los puntos a otra región y sigue su borde', async ({ page }) => {
  await openApp(page);
  await continent(page);
  await page.getByTestId('tool-region').click();
  // On a vertex, then two vertices further along the same edge: the one between is added.
  await clickNear(page, 0.3, 0.3);
  await clickNear(page, 0.4, 0.3);
  expect(round(await drawing(page))).toEqual([[0.3, 0.3], [0.35, 0.3], [0.4, 0.3]]);
  // "Last point" takes the traced point back with it.
  await page.evaluate(() => (window as any).__app.editor.undoPoint());
  expect(round(await drawing(page))).toEqual([[0.3, 0.3]]);
  // On an edge between two vertices: exactly on it.
  await clickNear(page, 0.425, 0.3);
  const onEdge = (await drawing(page)).at(-1)!;
  expect(onEdge.v).toBeCloseTo(0.3, 9);
  expect(Math.abs(onEdge.u - 0.425)).toBeLessThan(0.01);
  expect(await drawing(page)).toHaveLength(4);
  // Alt: no magnet.
  await clickNear(page, 0.45, 0.2, { alt: true });
  const free = (await drawing(page)).at(-1)!;
  // Back to the continent's left side; finishing closes the region along the border.
  await page.keyboard.press('Escape');
  await clickNear(page, 0.3, 0.3);
  await clickNear(page, 0.2, 0.4, { alt: true });
  await clickNear(page, 0.3, 0.45);
  await page.keyboard.press('Enter');
  const region = await page.evaluate(() => (window as any).__app.editor.selected);
  expect(region.kind).toBe('region');
  const pts = round(region.points);
  expect(pts[0]).toEqual([0.3, 0.3]);
  expect(pts.slice(2)).toEqual([[0.3, 0.45], [0.3, 0.4], [0.3, 0.35]]);
  expect(free.v).toBeLessThan(0.21);
  expect(free.u).not.toBe(0.45);
});

test('un vértice arrastrado se pega a otra región; sin imán, no', async ({ page }) => {
  await openApp(page);
  await continent(page);
  // A triangle near the continent's top right corner.
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.setTool('region');
    for (const [u, v] of [[0.55, 0.2], [0.65, 0.2], [0.6, 0.25]]) app.editor.addPoint({ u, v });
    app.editor.finishDrawing();
  });
  // Drag its first vertex to just off the corner (0.5, 0.3).
  const from = await flatPoint(page, 0.55, 0.2);
  const to = await flatPoint(page, 0.5, 0.3);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x + 4, to.y + 3, { steps: 6 });
  await page.mouse.up();
  let first = await appState<{ u: number; v: number }>(page, 'app.editor.selected.points[0]');
  expect(round([first])).toEqual([[0.5, 0.3]]);
  // Magnet off: it stays where it is dropped.
  await page.getByTestId('tool-region').click();
  await page.getByTestId('snap').uncheck();
  await page.getByTestId('tool-select').click();
  const back = await flatPoint(page, 0.5, 0.3);
  const away = await flatPoint(page, 0.5, 0.25);
  await page.mouse.move(back.x, back.y);
  await page.mouse.down();
  await page.mouse.move(away.x + 4, away.y + 3, { steps: 6 });
  await page.mouse.up();
  first = await appState<{ u: number; v: number }>(page, 'app.editor.selected.points[0]');
  expect(first.v).toBeLessThan(0.27);
  expect(first.u).not.toBe(0.5);
  // The choice is kept for next time.
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).__app.autosave.saveNow());
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  expect(await appState<boolean>(page, 'app.editor.snapEnabled')).toBe(false);
});
