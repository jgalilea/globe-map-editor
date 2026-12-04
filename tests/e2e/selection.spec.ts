import { expect, test, type Page } from '@playwright/test';
import { appState, clickMap, drawPath, flatPoint, openApp } from './helpers';

const items = (page: Page) => appState<any[]>(page, 'app.project.layers.flatMap(l => l.items)');
const selected = (page: Page) => appState<string[]>(page, 'app.editor.selectedIds');

/** Two names and a region, then back to the select tool with nothing selected. */
async function threeItems(page: Page): Promise<void> {
  await page.getByTestId('tool-label').click();
  await clickMap(page, 0.2, 0.3);
  await clickMap(page, 0.3, 0.3);
  await drawPath(page, 'region', [[0.5, 0.5], [0.6, 0.5], [0.6, 0.6], [0.5, 0.6]]);
  await page.getByTestId('tool-select').click();
  await page.keyboard.press('Escape');
  expect(await selected(page)).toEqual([]);
}

test('duplicar, copiar, cortar y pegar elementos', async ({ page }) => {
  await openApp(page);
  await threeItems(page);
  await clickMap(page, 0.2, 0.3);
  const original = (await items(page)).find((i) => i.kind === 'label');
  // Ctrl+D: a copy next to it, selected, in the same layer.
  await page.keyboard.press('Control+d');
  let all = await items(page);
  expect(all.filter((i) => i.kind === 'label')).toHaveLength(3);
  const dupId = (await selected(page))[0];
  const dup = all.find((i) => i.id === dupId);
  expect(dup.id).not.toBe(original.id);
  expect(dup.text).toBe(original.text);
  expect(dup.u).toBeGreaterThan(original.u);
  // Ctrl+C, then Ctrl+V with the pointer on the map: the copy goes there.
  await clickMap(page, 0.55, 0.55);
  await page.keyboard.press('Control+c');
  const to = await flatPoint(page, 0.8, 0.3);
  await page.mouse.move(to.x, to.y);
  await page.keyboard.press('Control+v');
  all = await items(page);
  const regions = all.filter((i) => i.kind === 'region');
  expect(regions).toHaveLength(2);
  const pastedId = (await selected(page))[0];
  const pasted = regions.find((r) => r.id === pastedId);
  const cu = pasted.points.reduce((a: number, p: any) => a + p.u, 0) / 4;
  const cv = pasted.points.reduce((a: number, p: any) => a + p.v, 0) / 4;
  expect(cu).toBeCloseTo(0.8, 2);
  expect(cv).toBeCloseTo(0.3, 2);
  // One undo takes the paste back.
  await page.keyboard.press('Control+z');
  expect((await items(page)).filter((i) => i.kind === 'region')).toHaveLength(1);
  // Ctrl+X cuts; the panel offers to paste it back.
  await clickMap(page, 0.3, 0.3);
  await page.keyboard.press('Control+x');
  expect((await items(page)).filter((i) => i.kind === 'label')).toHaveLength(2);
  await expect(page.getByTestId('paste')).toBeVisible();
  await page.getByTestId('paste').click();
  expect((await items(page)).filter((i) => i.kind === 'label')).toHaveLength(3);
  // The buttons do the same.
  await page.getByTestId('duplicate-item').click();
  expect((await items(page)).filter((i) => i.kind === 'label')).toHaveLength(4);
});

test('seleccionar varios con Mayús, moverlos juntos, pintarlos y borrarlos', async ({ page }) => {
  await openApp(page);
  await threeItems(page);
  await clickMap(page, 0.2, 0.3);
  await page.keyboard.down('Shift');
  await clickMap(page, 0.55, 0.55);
  await page.keyboard.up('Shift');
  expect(await selected(page)).toHaveLength(2);
  await expect(page.getByTestId('multi-props')).toBeVisible();
  await expect(page.getByTestId('multi-item')).toHaveCount(2);
  // Shift+click again takes one out.
  await page.keyboard.down('Shift');
  await clickMap(page, 0.55, 0.55);
  await clickMap(page, 0.55, 0.55);
  await page.keyboard.up('Shift');
  expect(await selected(page)).toHaveLength(2);

  // Dragging one moves both.
  const before = await items(page);
  const a = await flatPoint(page, 0.55, 0.55);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 30, { steps: 5 });
  await page.mouse.up();
  const after = await items(page);
  const label0 = before.find((i) => i.kind === 'label');
  const label1 = after.find((i) => i.id === label0.id);
  const region0 = before.find((i) => i.kind === 'region');
  const region1 = after.find((i) => i.id === region0.id);
  expect(label1.u - label0.u).toBeGreaterThan(0.01);
  expect(region1.points[0].u - region0.points[0].u).toBeCloseTo(label1.u - label0.u, 4);
  expect(region1.points[0].v - region0.points[0].v).toBeCloseTo(label1.v - label0.v, 4);
  // The other name didn't move.
  const other = before.filter((i) => i.kind === 'label')[1];
  expect(after.find((i) => i.id === other.id).u).toBe(other.u);

  // One colour for all.
  await page.getByTestId('multi-color').click();
  await page.getByTestId('color-hex').fill('#ff0000');
  await page.keyboard.press('Enter');
  const painted = await items(page);
  expect(painted.find((i) => i.id === label0.id).color).toBe('#ff0000');
  expect(painted.find((i) => i.id === region0.id).fill).toBe('#ff0000');

  // Delete removes both.
  await page.keyboard.press('Delete');
  expect(await items(page)).toHaveLength(1);
});

test('Mayús+arrastrar en un hueco selecciona con un rectángulo; Ctrl+A todo', async ({ page }) => {
  await openApp(page);
  await threeItems(page);
  const a = await flatPoint(page, 0.15, 0.25);
  const b = await flatPoint(page, 0.35, 0.4);
  await page.keyboard.down('Shift');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  // The two names, not the region; the map didn't pan.
  const ids = await selected(page);
  expect(ids).toHaveLength(2);
  const all = await items(page);
  expect(ids.every((id) => all.find((i) => i.id === id).kind === 'label')).toBe(true);
  await page.keyboard.press('Control+a');
  expect(await selected(page)).toHaveLength(3);
  await page.keyboard.press('Escape');
  expect(await selected(page)).toEqual([]);
});

test('en táctil, el botón de seleccionar varios hace que cada toque añada', async ({ page }) => {
  await openApp(page);
  await threeItems(page);
  await clickMap(page, 0.2, 0.3);
  await page.getByTestId('multi-select').click();
  await expect(page.getByTestId('multi-select')).toHaveAttribute('aria-pressed', 'true');
  await clickMap(page, 0.3, 0.3);
  await clickMap(page, 0.55, 0.55);
  expect(await selected(page)).toHaveLength(3);
  // Selecting from the layer list adds too.
  await page.getByTestId('layer-item').first().click();
  expect(await selected(page)).toHaveLength(2);
});

test('una capa bloqueada no se selecciona ni se mueve en el mapa', async ({ page }) => {
  await openApp(page);
  await threeItems(page);
  const regionLayer = page.locator('.layer', { has: page.getByTestId('layer-item').filter({ hasText: 'Región' }) });
  const layerId = await regionLayer.getAttribute('data-layer-id');
  const locked = () => appState<boolean>(page, `app.project.layers.find(l => l.id === ${JSON.stringify(layerId)}).locked`);
  // The lock is with the active layer's options.
  await regionLayer.getByTestId('layer-name').click();
  await page.keyboard.press('Escape');
  await regionLayer.getByTestId('layer-lock').click();
  expect(await locked()).toBe(true);
  await expect(regionLayer.getByTestId('layer-locked')).toBeVisible();
  // A click on it on the map selects nothing (and a drag pans instead).
  await clickMap(page, 0.55, 0.55);
  expect(await selected(page)).toEqual([]);
  await page.keyboard.press('Control+a');
  expect(await selected(page)).toHaveLength(2);
  // From the list it can be selected to edit, but not dragged.
  await page.keyboard.press('Escape');
  await regionLayer.getByTestId('layer-item').click();
  await expect(page.getByTestId('locked-note')).toBeVisible();
  const before = await items(page);
  const a = await flatPoint(page, 0.55, 0.55);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y, { steps: 5 });
  await page.mouse.up();
  const region = (await items(page)).find((i) => i.kind === 'region');
  expect(region.points).toEqual(before.find((i) => i.kind === 'region').points);
  // And unlocked again.
  await regionLayer.getByTestId('layer-lock').click();
  expect(await locked()).toBe(false);
});

test('las flechas mueven lo seleccionado y se deshace de una vez', async ({ page }) => {
  await openApp(page);
  await threeItems(page);
  await clickMap(page, 0.2, 0.3);
  await page.keyboard.down('Shift');
  await clickMap(page, 0.3, 0.3);
  await page.keyboard.up('Shift');
  const before = (await items(page)).filter((i) => i.kind === 'label');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const after = (await items(page)).filter((i) => i.kind === 'label');
  for (const [i, b] of before.entries()) {
    expect(after[i].u).toBeGreaterThan(b.u);
    expect(after[i].v).toBeGreaterThan(b.v);
    // Screen pixels, not map units: a few pixels is a tiny step.
    expect(after[i].u - b.u).toBeLessThan(0.01);
  }
  // The two labels moved by the same amount.
  expect(after[0].u - before[0].u).toBeCloseTo(after[1].u - before[1].u, 6);
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+z');
  const undone = (await items(page)).filter((i) => i.kind === 'label');
  expect(undone.map((l) => [l.u, l.v])).toEqual(before.map((l) => [l.u, l.v]));
});

test('buscar en la lista de capas y llevar el mapa a un elemento', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    for (const [u, v, text] of [[0.2, 0.3, 'Valdoria'], [0.7, 0.6, 'Norte'], [0.85, 0.2, 'Valle Gris'], [0.4, 0.75, 'Región Sur']]) app.editor.addLabelAt({ u, v }, text);
    app.editor.select(null);
  });
  const search = page.getByTestId('layer-search');
  const listed = page.getByTestId('layer-item');
  // Without case or accents; layers with nothing found are left out.
  await search.fill('VAL');
  await expect(listed).toHaveText(['Valle Gris', 'Valdoria']);
  await expect(page.locator('[data-testid="layer"]')).toHaveCount(1);
  await search.fill('region');
  await expect(listed).toHaveText(['Región Sur']);
  await search.fill('zzz');
  await expect(page.getByTestId('search-none')).toBeVisible();
  // Enter selects everything found.
  await search.fill('val');
  await search.press('Enter');
  expect((await selected(page)).length).toBe(2);
  // Double-click: that item in the middle of the view, zoomed in.
  const before = await appState<number>(page, 'app.flat.mapW');
  await listed.filter({ hasText: 'Valle Gris' }).dblclick();
  const at = await page.evaluate(() => {
    const a = (window as any).__app;
    return { s: a.flat.uvToScreen(a.editor.selected), w: a.flat.element.clientWidth, h: a.flat.element.clientHeight, mapW: a.flat.mapW };
  });
  expect(at.mapW).toBeGreaterThan(before * 2);
  expect(Math.abs(at.s.x - at.w / 2)).toBeLessThan(2);
  expect(Math.abs(at.s.y - at.h / 2)).toBeLessThan(2);
  // F does the same on the globe; Esc in the box clears the search.
  await page.getByTestId('view-globe').click();
  await page.getByTestId('focus-item').click();
  const g = await page.evaluate(() => {
    const a = (window as any).__app;
    return { s: a.globe.uvToScreen(a.editor.selected), w: a.globe.element.clientWidth, h: a.globe.element.clientHeight };
  });
  expect(Math.abs(g.s.x - g.w / 2)).toBeLessThan(2);
  expect(Math.abs(g.s.y - g.h / 2)).toBeLessThan(2);
  await search.press('Escape');
  await expect(listed).toHaveCount(4);
});
