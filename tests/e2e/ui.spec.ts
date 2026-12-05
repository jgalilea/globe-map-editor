import { expect, test } from '@playwright/test';
import { clickMap, drawPath, openApp } from './helpers';

test('los menús Archivo y Exportar se abren, se recorren con el teclado y se cierran', async ({ page }) => {
  await openApp(page);
  const file = page.getByTestId('file-menu');
  const list = page.getByTestId('file-menu-list');
  await file.click();
  await expect(list).toBeVisible();
  await expect(file).toHaveAttribute('aria-expanded', 'true');
  await expect(list.getByRole('menuitem')).toHaveText(['Nuevo mapa', /Abrir proyecto/, /Guardar proyecto/, /Versiones guardadas/, /Subir imagen del mapa/, 'Planeta aleatorio']);
  // Esc closes it, even with the focus still on the button.
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(file).toHaveAttribute('aria-expanded', 'false');
  // Keyboard: arrow down opens it on the first action and moves through them.
  await file.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('new-project')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('open-project')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('random-planet')).toBeFocused();
  // Opening another menu closes this one.
  await page.getByTestId('export-menu').click();
  await expect(list).toHaveCount(0);
  await expect(page.getByTestId('export-menu-list')).toBeVisible();
  // A click elsewhere closes it, and does nothing else.
  await page.locator('aside.left').click({ position: { x: 100, y: 600 } });
  await expect(page.getByTestId('export-menu-list')).toHaveCount(0);
});

test('Exportar → Animación GIF lleva a sus ajustes', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('export-menu').click();
  await page.getByTestId('export-gif').click();
  await expect(page.getByTestId('tab-planet')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('gif-create')).toBeInViewport();
});

test('Ctrl+S guarda el proyecto', async ({ page }) => {
  await openApp(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  expect(dl.suggestedFilename()).toMatch(/\.globe\.json$/);
});

test('el panel derecho: vacío sin selección, propiedades al seleccionar y planeta aparte', async ({ page }) => {
  await openApp(page);
  await expect(page.getByTestId('props-empty')).toBeVisible();
  await expect(page.getByTestId('props-empty')).toContainText('Nada seleccionado');
  // Planet settings are one tab away.
  await page.getByTestId('tab-planet').click();
  await expect(page.getByTestId('radius')).toBeVisible();
  await expect(page.getByTestId('props-empty')).toBeHidden();
  // Selecting something brings its properties back.
  await drawPath(page, 'route', [[0.4, 0.5], [0.5, 0.45]]);
  await expect(page.getByTestId('tab-props')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('route-name')).toBeVisible();
  await expect(page.locator('.props-title')).toContainText('Ruta');
  // The × in the title deselects.
  await page.getByTestId('deselect').click();
  await expect(page.getByTestId('props-empty')).toBeVisible();
  // Measuring shows the measurement instead of the empty state.
  await page.getByTestId('tab-planet').click();
  await page.getByTestId('tool-measure').click();
  await expect(page.getByTestId('tab-props')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('measure-section')).toBeVisible();
  await expect(page.getByTestId('props-empty')).toBeHidden();
  await clickMap(page, 0.3, 0.5);
  await clickMap(page, 0.4, 0.5);
  await expect(page.getByTestId('measure-result')).toContainText('km');
});

test('las opciones de cada herramienta aparecen sobre el mapa solo con esa herramienta', async ({ page }) => {
  await openApp(page);
  await expect(page.getByTestId('tool-options')).toBeHidden();
  await page.getByTestId('tool-label').click();
  await expect(page.getByTestId('label-preset')).toBeVisible();
  await expect(page.getByTestId('wand-options')).toBeHidden();
  await page.getByTestId('tool-wand').click();
  await expect(page.getByTestId('wand-tolerance')).toBeVisible();
  await expect(page.getByTestId('label-options')).toBeHidden();
  // Routes and regions: the magnet.
  await page.getByTestId('tool-route').click();
  await expect(page.getByTestId('snap')).toBeVisible();
  await expect(page.getByTestId('wand-options')).toBeHidden();
  await page.getByTestId('tool-measure').click();
  await expect(page.getByTestId('tool-options')).toBeHidden();
});

test('la ayuda se abre en un diálogo y no cambia de herramienta al teclear', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('help').click();
  const help = page.getByTestId('help-dialog');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Primeros pasos');
  await page.keyboard.press('r');
  await expect(page.getByTestId('tool-select')).toHaveClass(/active/);
  await page.getByTestId('help-close').click();
  await expect(help).toBeHidden();
  // A click on the darkened backdrop closes it too.
  await page.getByTestId('help').click();
  await expect(help).toBeVisible();
  await page.mouse.click(10, 450);
  await expect(help).toBeHidden();
});

test('las capas: añadir desde el menú y acciones al pasar el ratón', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('add-layer').click();
  await expect(page.getByTestId('add-layer-list').getByRole('menuitem')).toHaveCount(3);
  await page.getByTestId('add-layer-regions').click();
  const first = page.getByTestId('layer').first();
  await expect(first).toHaveAttribute('data-layer-type', 'regions');
  // The active layer shows its opacity; the others do not.
  await expect(first.getByTestId('layer-opacity-value')).toBeVisible();
  await expect(page.getByTestId('layer').nth(1).getByTestId('layer-opacity-value')).toBeHidden();
  // Move and delete buttons show on hover, without hiding the name.
  const actions = page.getByTestId('layer').nth(2).locator('.layer-actions');
  await page.mouse.move(5, 5);
  await expect(actions).toHaveCSS('opacity', '0');
  await page.getByTestId('layer').nth(2).locator('.layer-head').hover();
  await expect(actions).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('layer').nth(2).getByTestId('layer-name')).toBeVisible();
  // Hiding a layer greys out its card.
  await first.getByTestId('layer-visible').uncheck();
  await expect(first).toHaveClass(/hidden-layer/);
});

test('el tema es automático por defecto y se puede fijar claro u oscuro', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  const html = page.locator('html');
  const body = page.locator('body');
  /** Colour of the flat view's canvas outside the map (top-left corner). */
  const mapBackground = () =>
    page.evaluate(() => {
      const c = document.querySelector('[data-testid="flat-view"] canvas') as HTMLCanvasElement;
      return Array.from(c.getContext('2d')!.getImageData(1, 1, 1, 1).data.slice(0, 3));
    });
  // Automatic: the system's light colours, with nothing saved.
  await expect(html).not.toHaveAttribute('data-theme');
  await expect(body).toHaveCSS('background-color', 'rgb(238, 241, 246)');
  // The Settings menu ticks the current choice.
  const themeChosen = async () => {
    await page.getByTestId('settings').click();
    const chosen = await page.getByTestId('settings-list').locator('[aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    await page.keyboard.press('Escape');
    return chosen;
  };
  expect(await themeChosen()).toEqual(['theme-auto', 'lang-es']);
  // And it follows the system when it changes.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(body).toHaveCSS('background-color', 'rgb(11, 15, 23)');
  await expect.poll(mapBackground).toEqual([13, 17, 23]);
  // Light chosen: stays light on a dark system, after reloading too.
  await page.getByTestId('settings').click();
  await expect(page.getByTestId('settings-list').getByRole('menuitemradio')).toHaveText(['Automático', 'Claro', 'Oscuro', 'Español', 'English']);
  await page.getByTestId('theme-light').click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(body).toHaveCSS('background-color', 'rgb(238, 241, 246)');
  await expect.poll(mapBackground).toEqual([227, 232, 240]);
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await expect(html).toHaveAttribute('data-theme', 'light');
  expect(await themeChosen()).toEqual(['theme-light', 'lang-es']);
  // Dark chosen on a light system.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByTestId('settings').click();
  await page.getByTestId('theme-dark').click();
  await expect(body).toHaveCSS('background-color', 'rgb(11, 15, 23)');
  // Back to automatic: nothing saved, the system's colours again.
  await page.getByTestId('settings').click();
  await page.getByTestId('theme-auto').click();
  await expect(html).not.toHaveAttribute('data-theme');
  await expect(body).toHaveCSS('background-color', 'rgb(238, 241, 246)');
  expect(await page.evaluate(() => localStorage.getItem('globe-map-editor-theme'))).toBeNull();
});

test('el selector de color se abre dentro de la pantalla y aplica, confirma y deshace', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'region', [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [0.3, 0.5]]);
  const fill = () => page.evaluate(() => (window as any).__app.project.layers[1].items[0].fill);
  const before = await fill();
  // The fill colour box is near the right edge of the window.
  const input = page.locator('[data-pane="props"] .field-color input[type="color"]').first();
  await input.click();
  const picker = page.getByTestId('color-picker');
  await expect(picker).toBeVisible();
  const box = (await picker.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  // Its contents stay inside it too.
  const hexBox = (await page.getByTestId('color-hex').boundingBox())!;
  expect(hexBox.x + hexBox.width).toBeLessThanOrEqual(box.x + box.width);
  // Typing a code applies it at once; Enter closes and records it (one undo step).
  await page.getByTestId('color-hex').fill('#c0ffee');
  expect(await fill()).toBe('#c0ffee');
  await page.getByTestId('color-hex').press('Enter');
  await expect(picker).toHaveCount(0);
  await page.getByTestId('undo').click();
  expect(await fill()).toBe(before);
  // Dragging in the square, past its edge: the darkest corner is black.
  await input.click();
  const area = (await page.getByTestId('color-area').boundingBox())!;
  await page.mouse.move(area.x + 5, area.y + 5);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width + 30, area.y + area.height + 30, { steps: 4 });
  await page.mouse.up();
  expect(await fill()).toBe('#000000');
  // Esc gives up: back to the colour it had when it opened.
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  expect(await fill()).toBe(before);
  // A quick colour, then a click outside closes it.
  await input.click();
  await picker.locator('.cp-swatch[title="#d94841"]').click();
  expect(await fill()).toBe('#d94841');
  await page.mouse.click(5, vp.height - 5);
  await expect(picker).toHaveCount(0);
  expect(await fill()).toBe('#d94841');
});

test('el selector de color recuerda los últimos colores elegidos (no los cancelados con Esc)', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'region', [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [0.3, 0.5]]);
  const input = page.locator('[data-pane="props"] .field-color input[type="color"]').first();
  const picker = page.getByTestId('color-picker');
  await input.click();
  // Nothing chosen yet in this browser: no "Recent" row.
  await expect(page.getByTestId('color-recent')).toHaveCount(0);
  for (const c of ['#112233', '#445566']) {
    await page.getByTestId('color-hex').fill(c);
    await page.getByTestId('color-hex').press('Enter');
    await expect(picker).toHaveCount(0);
    await input.click();
  }
  // Given up with Esc: not remembered.
  await page.getByTestId('color-hex').fill('#778899');
  await page.keyboard.press('Escape');
  await input.click();
  const recent = page.getByTestId('recent-swatch');
  expect(await recent.evaluateAll((els) => els.map((e) => e.getAttribute('title')))).toEqual(['#445566', '#112233']);
  // One click gives it back, and it moves to the front.
  await recent.nth(1).click();
  await page.mouse.click(5, page.viewportSize()!.height - 5);
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__app.project.layers[1].items[0].fill)).toBe('#112233');
  // Kept across reloads (in this browser, not in the project).
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('globe-map-editor-recent-colors')!))).toEqual(['#112233', '#445566']);
});
