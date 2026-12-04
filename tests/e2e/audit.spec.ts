import { expect, test } from '@playwright/test';
import { appState, clickMap, drawPath, makePng, menuAction, openApp, planetPanel } from './helpers';

test('los ajustes del globo hechos antes de abrirlo se respetan', async ({ page }) => {
  await openApp(page);
  await planetPanel(page, 'Globo');
  await page.getByTestId('globe-axis').check();
  await page.getByTestId('globe-tilt-value').fill('40');
  await page.getByTestId('globe-tilt-value').press('Enter');
  await page.getByTestId('view-globe').click();
  expect(await appState<any>(page, 'app.globe.settings')).toMatchObject({ showAxis: true, tilt: 40 });
  // The form now edits the live globe.
  await page.getByTestId('globe-axis').uncheck();
  expect(await appState<boolean>(page, 'app.globe.settings.showAxis')).toBe(false);
});

test('los ajustes del globo sobreviven a una recarga en vista globo', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('view-globe').click();
  await planetPanel(page, 'Globo');
  await page.getByTestId('globe-axis').check();
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).__app.autosave.saved);
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  expect(await appState<string>(page, 'app.view')).toBe('globe');
  expect(await appState<boolean>(page, 'app.globe.settings.showAxis')).toBe(true);
});

test('Intro termina la ruta aunque el foco esté en el botón de la herramienta', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('tool-route').click(); // focus stays on the button
  await clickMap(page, 0.3, 0.5);
  await clickMap(page, 0.4, 0.5);
  await page.getByTestId('tool-route').focus();
  await page.keyboard.press('Enter');
  expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(1);
  await expect(page.getByTestId('tool-select')).toHaveClass(/active/);
});

test('un proyecto malicioso o corrupto no bloquea la página', async ({ page }) => {
  await openApp(page);
  // 50 000 points along a winding path (cut to 5 000 on import). A zigzag across the whole
  // planet would only measure the CI machine's emulated GPU, not the app.
  const huge = Array.from({ length: 50_000 }, (_, i) => ({ u: 0.1 + (0.8 * i) / 50_000, v: 0.5 + 0.2 * Math.sin(i / 500) }));
  const file = {
    app: 'globe-map-editor',
    image: null,
    seed: 3,
    project: {
      name: 'x'.repeat(100_000),
      layers: [
        { type: 'labels', items: [{ kind: 'label', u: 0.5, v: 0.5, text: 'y'.repeat(100_000), size: 1e9, spacing: 1e9 }] },
        { type: 'routes', items: [{ kind: 'route', points: huge, width: 1e9 }] },
      ],
      settings: { radiusKm: 1e300 },
    },
  };
  // How fast it is cut down is measured in the unit tests (model.test.ts); timing it here would
  // time the CI machine's emulated GPU drawing it. Here: it loads, and the page still answers.
  await page.getByTestId('project-input').setInputFiles({ name: 'evil.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.getByTestId('toast').last()).toContainText('Proyecto cargado', { timeout: 40_000 });
  await page.getByTestId('tab-planet').click();
  await expect(page.getByTestId('tab-planet')).toHaveAttribute('aria-selected', 'true');
  const p = await appState<any>(page, 'app.project');
  expect(p.name.length).toBeLessThanOrEqual(200);
  expect(p.layers[0].items[0].text.length).toBeLessThanOrEqual(500);
  expect(p.layers[0].items[0].size).toBeLessThanOrEqual(400);
  expect(p.layers[1].items[0].points.length).toBeLessThanOrEqual(5000);
  expect(p.layers[1].items[0].width).toBeLessThanOrEqual(100);
  expect(p.settings.radiusKm).toBeLessThanOrEqual(1e9);
});

test('el globo no redibuja continuamente cuando está quieto', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('view-globe').click();
  await page.waitForTimeout(800); // let damping settle
  const count = () => page.evaluate(() => (window as any).__app.globe.renderer.info.render.frame as number);
  const a = await count();
  await page.waitForTimeout(600);
  const b = await count();
  expect(b - a).toBeLessThanOrEqual(1);
  // Auto-rotation does animate.
  await page.evaluate(() => (window as any).__app.globe.applySettings({ autoRotate: true }));
  const c = await count();
  await page.waitForTimeout(400);
  expect((await count()) - c).toBeGreaterThan(5);
});

test('rechaza imágenes demasiado grandes con un aviso', async ({ page }) => {
  await openApp(page);
  // Simulated: the limit check runs on the decoded size.
  const msg = await page.evaluate(() => (window as any).__app.imageTooLarge(40000, 20000));
  expect(msg).toContain('demasiado grande');
  expect(await page.evaluate(() => (window as any).__app.imageTooLarge(8192, 4096))).toBeNull();
});

test('regenerar el GIF libera el anterior', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const w = window as any;
    w.__revoked = 0;
    const orig = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (u: string) => {
      w.__revoked++;
      orig(u);
    };
  });
  await planetPanel(page, 'Animación GIF');
  await page.getByTestId('gif-size').selectOption('256');
  await page.getByTestId('gif-speed-value').fill('180');
  await page.getByTestId('gif-speed-value').press('Enter');
  await page.getByTestId('gif-fps-value').fill('5');
  await page.getByTestId('gif-fps-value').press('Enter');
  await page.getByTestId('gif-create').click();
  await expect(page.getByTestId('gif-preview')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('gif-create').click();
  await expect(page.getByTestId('gif-preview')).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => (window as any).__revoked)).toBeGreaterThanOrEqual(1);
});

test('sin errores de la política de seguridad (CSP) al usar la app', async ({ page }) => {
  const errors = await openApp(page);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("object-src 'none'");
  const png = await makePng(page, 400, 200);
  await page.getByTestId('file-input').setInputFiles({ name: 'm.png', mimeType: 'image/png', buffer: png });
  await drawPath(page, 'route', [[0.2, 0.5], [0.3, 0.45]]);
  await page.getByTestId('view-globe').click();
  await page.waitForTimeout(300);
  const [dl] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'export-map')]);
  expect(dl.suggestedFilename()).toMatch(/\.png$/);
  expect(errors.filter((e) => /Content Security Policy|CSP/i.test(e))).toEqual([]);
});
