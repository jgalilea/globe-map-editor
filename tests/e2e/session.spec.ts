import { expect, test } from '@playwright/test';
import { answer, appState, clickMap, compositePixel, drawPath, flatPoint, makePng, menuAction, openApp, planetPanel } from './helpers';

test('al recargar se recupera el mapa subido y todas las ediciones', async ({ page }) => {
  await openApp(page);
  const png = await makePng(page, 800, 400);
  await page.getByTestId('file-input').setInputFiles({ name: 'Reino.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByTestId('toast').first()).toContainText('800×400');
  await page.getByTestId('tool-label').click();
  await clickMap(page, 0.6, 0.4);
  await page.getByTestId('label-text').fill('Puerto Niebla');
  await page.getByTestId('label-text').press('Enter');
  await drawPath(page, 'route', [[0.2, 0.5], [0.3, 0.45]]);
  await planetPanel(page);
  await page.getByTestId('radius').fill('3000');
  await page.getByTestId('radius').press('Enter');
  await page.getByTestId('centre-lon').fill('90');
  await page.getByTestId('centre-lon').press('Enter');
  // Let the debounced autosave run, as a user would before pressing F5.
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).__app.autosave.saved);

  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await expect(page.getByTestId('toast')).toContainText('recuperado');
  await expect(page.getByTestId('project-name')).toHaveValue('Reino');
  expect(await appState<string>(page, 'app.project.layers[3].items[0].text')).toBe('Puerto Niebla');
  expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(1);
  expect(await appState<number>(page, 'app.project.settings.radiusKm')).toBe(3000);
  expect(await appState<number>(page, 'app.flat.centreLon')).toBeCloseTo(90);
  // The uploaded image is back (green rectangle at u 0.25–0.5).
  const green = await compositePixel(page, 0.375, 0.6);
  expect(green[1]).toBeGreaterThan(140);
  // Undo history starts fresh, the work is not lost.
  await expect(page.getByTestId('undo')).toBeDisabled();
});

test('«Nuevo» empieza de cero y ya no se recupera lo anterior', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'route', [[0.2, 0.5], [0.3, 0.45]]);
  await menuAction(page, 'new-project');
  await answer(page, true);
  expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(0);
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).__app.autosave.saved);
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(0);
});

test('«Nuevo» se puede cancelar', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'route', [[0.2, 0.5], [0.3, 0.45]]);
  await menuAction(page, 'new-project');
  await answer(page, false);
  expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(1);
});

test('desplazar el centro del plano permite dibujar rutas que cruzan el borde', async ({ page }) => {
  await openApp(page);
  // Put the antimeridian (u = 0/1) in the middle of the flat map.
  await page.getByTestId('centre-lon').fill('180');
  await page.getByTestId('centre-lon').press('Enter');
  expect(await appState<number>(page, 'app.flat.lonShift')).toBeCloseTo(0.5);
  // On screen these are 10 % left and right of the centre: u 0.9 and 1.1.
  await drawPath(page, 'route', [[0.4, 0.5], [0.6, 0.5]]);
  const pts = await appState<any[]>(page, 'app.project.layers[2].items[0].points');
  expect(pts[0].u).toBeCloseTo(0.9, 2);
  expect(pts[1].u).toBeCloseTo(1.1, 2);
  // 20 % of the equator ≈ 8 006 km, i.e. the short way across the edge.
  await expect(page.getByTestId('item-info')).toContainText(/Distancia: 8\.0\d\d km/);

  // Dragging the empty map sideways also rotates it, and ↺ resets it.
  await page.getByTestId('tool-select').click();
  await page.keyboard.press('Escape');
  const a = await flatPoint(page, 0.5, 0.9);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x - 100, a.y, { steps: 5 });
  await page.mouse.up();
  expect(await appState<number>(page, 'app.flat.lonShift')).not.toBeCloseTo(0.5);
  await page.getByTestId('centre-reset').click();
  expect(await appState<number>(page, 'app.flat.lonShift')).toBe(0);
  await expect(page.getByTestId('centre-lon')).toHaveValue('0');
});

test('con el mapa ampliado, el centro sigue al arrastre y los grados y ↺ mueven el mapa', async ({ page }) => {
  await openApp(page);
  const view = (await page.getByTestId('flat-view').boundingBox())!;
  // Zoomed in: the map is wider than the view and dragging pans it.
  await page.evaluate(([x, y]) => (window as any).__app.flat.zoomAt(x, y, 3), [view.width / 2, view.height / 2]);
  /** Longitude in the middle of the view, from what is drawn there. */
  const middleLon = () =>
    page.evaluate(([x, y]) => {
      const u = (window as any).__app.flat.screenToUV(x, y).u;
      const lon = ((((u - 0.5) * 360) % 360) + 360) % 360;
      return lon > 180 ? lon - 360 : lon;
    }, [view.width / 2, view.height / 2]);
  const box = page.getByTestId('centre-lon');
  await expect(box).toHaveValue('0');
  // Dragging the map to the right brings western longitudes to the middle: the box follows.
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width / 2 + 120, view.y + view.height / 2, { steps: 5 });
  await page.mouse.up();
  const after = await middleLon();
  expect(after).toBeLessThan(-5);
  expect(Number(await box.inputValue())).toBeCloseTo(after, 0);
  // Typing degrees moves the map there.
  await box.fill('90');
  await box.press('Enter');
  expect(await middleLon()).toBeCloseTo(90, 1);
  // ↺ puts longitude 0 back in the middle.
  await page.getByTestId('centre-reset').click();
  expect(await middleLon()).toBeCloseTo(0, 1);
  await expect(box).toHaveValue('0');
});

test('los valores se pueden restablecer a los predeterminados', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('tool-label').click();
  await page.getByTestId('label-preset').selectOption('continent');
  await clickMap(page, 0.5, 0.5);
  const reset = page.getByTestId('label-size-reset');
  await expect(reset).toBeHidden(); // already the default
  await page.getByTestId('label-size-value').fill('90');
  await page.getByTestId('label-size-value').press('Enter');
  await expect(reset).toBeVisible();
  await reset.click();
  // Continent default, not the generic one.
  expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(46);
  await expect(page.getByTestId('label-size-value')).toHaveValue('46');
  // Undo restores the custom value.
  await page.getByTestId('undo').click();
  expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(90);

  // No general "reset all" buttons, only per-value ones.
  await expect(page.locator('text=Restablecer valores predeterminados')).toHaveCount(0);
  await planetPanel(page);
  await page.getByTestId('scale-size-value').fill('3');
  await page.getByTestId('scale-size-value').press('Enter');
  await page.getByTestId('scale-size-reset').click();
  expect(await appState<number>(page, 'app.project.settings.scaleSize')).toBe(1);

  // Globe settings.
  await planetPanel(page, 'Globo');
  await page.getByTestId('globe-tilt-value').fill('60');
  await page.getByTestId('globe-tilt-value').press('Enter');
  await page.getByTestId('globe-tilt-reset').click();
  await expect(page.getByTestId('globe-tilt-value')).toHaveValue('23.5');

  // Layer opacity.
  const layer = page.getByTestId('layer').first();
  await layer.getByTestId('layer-opacity-value').fill('30');
  await layer.getByTestId('layer-opacity-value').press('Enter');
  await page.getByTestId('layer').first().getByTestId('layer-opacity-reset').click();
  expect(await appState<number>(page, 'app.project.layers[3].opacity')).toBe(1);
});

test('la varita usa tolerancia 50 por defecto y se puede restablecer', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('w');
  await expect(page.getByTestId('wand-tolerance')).toHaveValue('50');
  await page.getByTestId('wand-tolerance').fill('10');
  expect(await appState<number>(page, 'app.editor.wandOptions.tolerance')).toBe(10);
  await page.getByTestId('wand-reset').click();
  await expect(page.getByTestId('wand-tolerance')).toHaveValue('50');
  expect(await appState<number>(page, 'app.editor.wandOptions.tolerance')).toBe(50);
});

test('pide confirmación antes de sustituir el mapa subido', async ({ page }) => {
  await openApp(page);
  const png = await makePng(page, 800, 400);
  await page.getByTestId('file-input').setInputFiles({ name: 'Reino.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByTestId('toast').first()).toContainText('800×400');
  const image = () => appState<string | null>(page, 'app.baseImageDataUrl');

  // Cancel: the uploaded map stays.
  await menuAction(page, 'random-planet');
  expect(await answer(page, false)).toContain('no se puede deshacer');
  expect(await image()).not.toBeNull();

  // The upload button asks too (and does not open the file picker when cancelled).
  const chooser = page.waitForEvent('filechooser', { timeout: 1500 }).catch(() => null);
  await page.getByTestId('upload').click();
  await answer(page, false);
  expect(await chooser).toBeNull();
  expect(await image()).not.toBeNull();

  // Going ahead opens the file picker (the answer counts as the click that allows it).
  const picker = page.waitForEvent('filechooser', { timeout: 3000 });
  await page.getByTestId('upload').click();
  await answer(page, true);
  await picker;

  // Accept: replaced by a generated planet.
  await menuAction(page, 'random-planet');
  await answer(page, true);
  expect(await image()).toBeNull();
  expect(await appState<number | null>(page, 'app.seed')).not.toBeNull();
});

test('sin mapa propio, «Aleatorio» no pregunta', async ({ page }) => {
  await openApp(page);
  const before = await appState<number>(page, 'app.seed');
  await menuAction(page, 'random-planet');
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  expect(await appState<number>(page, 'app.seed')).not.toBe(before);
});

test('pide confirmación antes de abrir un proyecto sobre el trabajo actual', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'route', [[0.2, 0.5], [0.3, 0.45]]);
  const chooser = page.waitForEvent('filechooser', { timeout: 1500 }).catch(() => null);
  await menuAction(page, 'open-project');
  await answer(page, false);
  expect(await chooser).toBeNull();
  expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(1);
});

test('al recargar no aparece otro mapa antes del guardado', async ({ page }) => {
  await openApp(page);
  const png = await makePng(page, 800, 400);
  await page.getByTestId('file-input').setInputFiles({ name: 'Reino.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByTestId('toast').first()).toContainText('800×400');
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).__app.autosave.saved);

  // From the very start of the reloaded page, note what the map shows when it first appears.
  await page.addInitScript(() => {
    const w = window as any;
    w.__firstShown = null;
    new MutationObserver((_, obs) => {
      const vp = document.querySelector('[data-testid="viewport"]');
      if (vp && !vp.classList.contains('loading')) {
        w.__firstShown = { uploaded: w.__app?.baseImageDataUrl != null, seed: w.__app?.seed ?? null };
        obs.disconnect();
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  const first = await page.evaluate(() => (window as any).__firstShown);
  expect(first).toEqual({ uploaded: true, seed: null });
  await expect(page.getByTestId('loading')).toBeHidden();
});

test('sin nada guardado, arranca con el planeta generado', async ({ page }) => {
  await openApp(page);
  expect(await appState<number>(page, 'app.seed')).toBe(7);
  await expect(page.getByTestId('loading')).toBeHidden();
  await expect(page.getByTestId('flat-view')).toBeVisible();
});

test('la cuadrícula de meridianos y paralelos se dibuja en el mapa y se guarda', async ({ page }) => {
  await openApp(page);
  await planetPanel(page);
  await page.locator('[data-pane="planet"] summary', { hasText: 'Cuadrícula' }).click();
  // On the prime meridian (u 0.5) at 37.5°S, away from the degree labels.
  const at = () => compositePixel(page, 0.5, (90 + 37.5) / 180);
  const before = await at();
  await page.getByTestId('grid').check();
  await expect.poll(at).not.toEqual(before);
  const lined = await at();
  // White lines: brighter than the map underneath.
  expect(lined[0] + lined[1] + lined[2]).toBeGreaterThan(before[0] + before[1] + before[2]);
  await page.getByTestId('grid-step').selectOption('45');
  expect(await appState<number>(page, 'app.project.settings.gridStep')).toBe(45);
  // Saved with the project.
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).__app.autosave.saved);
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  expect(await appState<boolean>(page, 'app.project.settings.grid')).toBe(true);
  expect(await appState<number>(page, 'app.project.settings.gridStep')).toBe(45);
});

test('borrar una capa con elementos pregunta en un diálogo propio (Esc cancela)', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'route', [[0.2, 0.5], [0.3, 0.45]]);
  const routes = page.locator('[data-testid=layer][data-layer-type=routes]');
  const count = () => appState<number>(page, 'app.project.layers.length');
  const before = await count();
  await routes.getByTestId('layer-delete').click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Rutas');
  await expect(dialog.getByTestId('confirm-cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await count()).toBe(before);
  await routes.getByTestId('layer-delete').click();
  await answer(page, true);
  expect(await count()).toBe(before - 1);
  // It can be undone.
  await page.getByTestId('undo').click();
  expect(await count()).toBe(before);
});
