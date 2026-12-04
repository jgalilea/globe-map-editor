import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import { appState, menuAction, openApp, planetPanel } from './helpers';

test('título y leyenda: se muestran, se arrastran sobre el mapa y salen en la exportación', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const e = app.editor;
    app.project.name = 'Reinos de Aldmere';
    e.labelPreset = 'capital';
    e.addLabelAt({ u: 0.3, v: 0.35 }, 'Aldmere');
    e.labelPreset = 'city';
    e.addLabelAt({ u: 0.4, v: 0.4 }, 'Brisa');
    e.addLabelAt({ u: 0.45, v: 0.3 }, 'Torreón');
    e.setTool('route');
    for (const q of [[0.3, 0.35], [0.4, 0.4]]) e.addPoint({ u: q[0], v: q[1] });
    e.finishDrawing().name = 'Camino Real';
    e.select(null);
    app.commit();
  });
  await planetPanel(page, 'Título y leyenda');
  await page.getByTestId('title-show').check();
  await page.getByTestId('title-subtitle').fill('Año 1024');
  await page.getByTestId('title-subtitle').press('Enter');
  await page.getByTestId('legend-show').check();
  // The legend lists what is on the map: two symbols (the cities share one) and the route.
  const entries = page.getByTestId('legend-entry-text');
  await expect(entries).toHaveCount(3);
  expect(await entries.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).placeholder))).toEqual(['Capital', 'Ciudad', 'Camino Real']);
  // Rename one and hide another.
  await entries.nth(1).fill('Villas');
  await entries.nth(1).press('Enter');
  await page.getByTestId('legend-entry-visible').nth(0).uncheck();
  expect(await appState(page, 'app.project.settings.legend.entries')).toEqual({ 'marker:star:#1e1e1e': { hidden: true }, 'marker:dot:#1e1e1e': { text: 'Villas' } });
  // Drag the title down on the flat map.
  const before = await appState<{ x: number; y: number }>(page, 'app.project.settings.title');
  const box = await page.evaluate(() => {
    const app = (window as any).__app;
    const frame = app.flat.decorationFrame();
    const r = app.flat.element.getBoundingClientRect();
    return { x: r.left + frame.x + frame.w * app.project.settings.title.x, y: r.top + frame.y + frame.h * 0.05 + 6, h: frame.h };
  });
  const hit = await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    const r = app.flat.element.getBoundingClientRect();
    return app.decorationAt(app.flat, { x: x - r.left, y: y - r.top })?.id ?? null;
  }, [box.x, box.y]);
  expect(hit).toBe('title');
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + box.h * 0.3, { steps: 6 });
  await page.mouse.up();
  const after = await appState<{ x: number; y: number }>(page, 'app.project.settings.title');
  expect(after.y).toBeGreaterThan(before.y + 0.2);
  // Nothing on the map was selected or moved, and one undo puts it back.
  expect(await appState<string[]>(page, 'app.editor.selectedIds')).toEqual([]);
  await page.keyboard.press('Control+z');
  expect((await appState<{ y: number }>(page, 'app.project.settings.title')).y).toBeCloseTo(before.y, 5);
  await page.keyboard.press('Control+y');
  // In the SVG: its own groups, the title and the legend's texts.
  const [dl] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'export-svg')]);
  const svg = (await fs.readFile((await dl.path())!)).toString();
  expect(svg).toContain('inkscape:label="Título"');
  expect(svg).toContain('inkscape:label="Leyenda"');
  expect(svg).toMatch(/>Reinos de Aldmere<\/text>/);
  expect(svg).toMatch(/>Año 1024<\/text>/);
  expect(svg).toMatch(/>Villas<\/text>/);
  expect(svg).toMatch(/>Camino Real<\/text>/);
  expect(svg).not.toMatch(/>Capital<\/text>/);
  // Not on the globe texture: the map picture is the same with or without them.
  const same = await page.evaluate(() => {
    const app = (window as any).__app;
    const grab = () => Array.from(app.composite.getContext('2d').getImageData(0, 0, app.composite.width, app.composite.height).data as Uint8ClampedArray);
    const shown = grab();
    app.project.settings.title.show = false;
    app.project.settings.legend.show = false;
    app.renderCompositeNow();
    const hidden = grab();
    return shown.length === hidden.length && shown.every((v, i) => v === hidden[i]);
  });
  expect(same).toBe(true);
});

test('clic en el título abre sus ajustes', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.project.settings.title.show = true;
    app.project.settings.title.y = 0.5;
    app.commit();
    app.refreshAll();
  });
  const at = await page.evaluate(() => {
    const app = (window as any).__app;
    const f = app.flat.decorationFrame();
    const r = app.flat.element.getBoundingClientRect();
    return { x: r.left + f.x + f.w / 2, y: r.top + f.y + f.h / 2 };
  });
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId('decor-settings')).toBeVisible();
  await expect(page.getByTestId('title-show')).toBeChecked();
});
