import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import { appState, flatPoint, menuAction, openApp, pngSize } from './helpers';

/**
 * Mean difference per colour channel (0–255) between the area export and the same part of the
 * whole-map export, both made 120 × 60. Without the scale bar, which each draws in its corner.
 */
async function areaVsWhole(page: Page): Promise<number> {
  return page.evaluate(() => {
    const app = (window as any).__app;
    app.project.settings.showScale = false;
    const a = app.project.settings.exportArea;
    const part = app.exports.areaCanvas() as HTMLCanvasElement;
    const whole = app.exports.mapCanvas(2048) as HTMLCanvasElement;
    const W = whole.width;
    const H = whole.height;
    const small = (draw: (ctx: CanvasRenderingContext2D) => void) => {
      const c = document.createElement('canvas');
      c.width = 120;
      c.height = 60;
      const ctx = c.getContext('2d')!;
      draw(ctx);
      return ctx.getImageData(0, 0, 120, 60).data;
    };
    const x = small((ctx) => ctx.drawImage(part, 0, 0, 120, 60));
    // The same rectangle of the whole map, in one or two pieces (across the antimeridian).
    const y = small((ctx) => {
      const du = a.u1 - a.u0;
      const first = Math.min(1, a.u1) - a.u0;
      ctx.drawImage(whole, a.u0 * W, a.v0 * H, first * W, (a.v1 - a.v0) * H, 0, 0, (120 * first) / du, 60);
      if (a.u1 > 1) ctx.drawImage(whole, 0, a.v0 * H, (a.u1 - 1) * W, (a.v1 - a.v0) * H, (120 * first) / du, 0, (120 * (a.u1 - 1)) / du, 60);
    });
    let sum = 0;
    for (let i = 0; i < x.length; i += 4) sum += Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]);
    return sum / ((x.length / 4) * 3);
  });
}

test('exportar solo una zona del mapa, en PNG y en SVG', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.labelPreset = 'city';
    app.editor.addLabelAt({ u: 0.62, v: 0.32 }, 'Valdoria');
    app.editor.select(null);
  });
  await page.getByTestId('view-globe').click();
  await menuAction(page, 'export-area');
  // On the flat map, with nothing to download until there is an area.
  expect(await appState<string>(page, 'app.view')).toBe('flat');
  await expect(page.getByTestId('area-actions')).toBeVisible();
  await expect(page.getByTestId('area-png')).toBeDisabled();
  const from = await flatPoint(page, 0.5, 0.2);
  const to = await flatPoint(page, 0.75, 0.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  const area = await appState<{ u0: number; u1: number; v0: number; v1: number }>(page, 'app.project.settings.exportArea');
  expect(area.u0).toBeCloseTo(0.5, 2);
  expect(area.u1).toBeCloseTo(0.75, 2);
  expect(area.v0).toBeCloseTo(0.2, 2);
  expect(area.v1).toBeCloseTo(0.5, 2);
  await expect(page.getByTestId('area-info')).toHaveText('90° × 54°');
  // Dragging did not select or move anything.
  expect(await appState<string[]>(page, 'app.editor.selectedIds')).toEqual([]);
  // Its width; the height follows.
  await page.getByTestId('area-width').fill('800');
  await page.getByTestId('area-width').press('Enter');
  await expect(page.getByTestId('area-size')).toHaveText('× 480 px');
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByTestId('area-png').click()]);
  expect(png.suggestedFilename()).toBe('mi-mundo-zona.png');
  expect(pngSize(await fs.readFile((await png.path())!))).toEqual({ w: 800, h: 480 });
  const [svg] = await Promise.all([page.waitForEvent('download'), page.getByTestId('area-svg').click()]);
  expect(svg.suggestedFilename()).toBe('mi-mundo-zona.svg');
  const text = (await fs.readFile((await svg.path())!)).toString();
  expect(text).toContain('width="800" height="480"');
  expect(text).toMatch(/>Valdoria<\/text>/);
  // It is that part of the map.
  expect(await areaVsWhole(page)).toBeLessThan(6);
  // Esc closes it; the area is kept with the project for next time.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('area-actions')).toBeHidden();
  await menuAction(page, 'export-area');
  await expect(page.getByTestId('area-png')).toBeEnabled();
});

test('una zona que cruza el antimeridiano se exporta entera', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.project.settings.exportArea = { u0: 0.9, u1: 1.1, v0: 0.3, v1: 0.6 };
    app.exports.startArea();
  });
  expect(await areaVsWhole(page)).toBeLessThan(6);
});
