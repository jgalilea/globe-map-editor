import { expect, test } from '@playwright/test';
import { clickMap, drawPath, openApp } from './helpers';

test('los menús Archivo y Exportar se abren, se recorren con el teclado y se cierran', async ({ page }) => {
  await openApp(page);
  const file = page.getByTestId('file-menu');
  const list = page.getByTestId('file-menu-list');
  await file.click();
  await expect(list).toBeVisible();
  await expect(file).toHaveAttribute('aria-expanded', 'true');
  await expect(list.getByRole('menuitem')).toHaveText(['Nuevo mapa', /Abrir proyecto/, /Guardar proyecto/, /Subir imagen del mapa/, 'Planeta aleatorio']);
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
  await page.getByTestId('tool-route').click();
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
