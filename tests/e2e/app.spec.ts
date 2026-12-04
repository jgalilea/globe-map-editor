import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { appState, clickMap, compositePixel, drawPath, flatPoint, makePng, menuAction, openApp, planetPanel, pngSize } from './helpers';

test.describe('carga y capas', () => {
  test('arranca con un planeta generado, capas por defecto y sin errores', async ({ page }) => {
    const errors = await openApp(page);
    await expect(page.getByTestId('layer')).toHaveCount(4);
    const names = await page.getByTestId('layer-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(names).toEqual(['Nombres', 'Rutas', 'Regiones', 'Continentes']);
    const px = await compositePixel(page, 0.5, 0.5);
    expect(px[3]).toBe(255);
    expect(errors).toEqual([]);
  });

  test('sube una imagen de mapa y la usa como textura', async ({ page }) => {
    await openApp(page);
    const png = await makePng(page, 800, 400);
    await page.getByTestId('file-input').setInputFiles({ name: 'Mi reino.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByTestId('toast')).toContainText('800×400');
    // Green rectangle at u 0.25–0.5, v 0.25–0.75 of the uploaded image.
    const green = await compositePixel(page, 0.375, 0.5);
    expect(green[1]).toBeGreaterThan(140);
    expect(green[0]).toBeLessThan(90);
    const blue = await compositePixel(page, 0.8, 0.5);
    expect(blue[2]).toBeGreaterThan(100);
    await expect(page.getByTestId('project-name')).toHaveValue('Mi reino');
  });

  test('avisa si la imagen no es 2:1', async ({ page }) => {
    await openApp(page);
    const png = await makePng(page, 600, 600);
    await page.getByTestId('file-input').setInputFiles({ name: 'cuadrado.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByTestId('toast')).toContainText('2:1');
  });

  test('añade, oculta, reordena y elimina capas', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('add-layer').click();
    await page.getByTestId('add-layer-routes').click();
    await expect(page.getByTestId('layer')).toHaveCount(5);
    await expect(page.getByTestId('layer').first()).toHaveAttribute('data-layer-type', 'routes');
    await expect(page.getByTestId('layer').first()).toHaveClass(/active/);
    // Move it down one step.
    await page.getByTestId('layer').first().getByTestId('layer-down').click();
    await expect(page.getByTestId('layer').nth(1)).toHaveAttribute('data-layer-type', 'routes');
    await expect(page.getByTestId('layer').nth(1).getByTestId('layer-name')).toHaveValue('Rutas 2');
    // Rename.
    await page.getByTestId('layer').nth(1).getByTestId('layer-name').fill('Rutas marítimas');
    await page.getByTestId('layer').nth(1).getByTestId('layer-name').press('Enter');
    expect(await appState<string[]>(page, 'app.project.layers.map(l => l.name)')).toContain('Rutas marítimas');
    // Delete (empty, no confirmation needed).
    await page.getByTestId('layer').nth(1).getByTestId('layer-delete').click();
    await expect(page.getByTestId('layer')).toHaveCount(4);
  });
});

test.describe('nombres', () => {
  test('coloca un nombre, lo edita y deshace/rehace', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tool-label').click();
    await page.getByTestId('label-preset').selectOption('continent');
    await clickMap(page, 0.4, 0.4);
    const text = page.getByTestId('label-text');
    await expect(text).toBeVisible();
    await text.fill('Valdoria');
    await text.press('Enter');
    await expect(page.getByTestId('layer').first().getByTestId('layer-item')).toHaveText(/Valdoria/);
    const label = await appState<any>(page, 'app.project.layers[3].items[0]');
    expect(label.kind).toBe('label');
    expect(label.uppercase).toBe(true);
    expect(label.u).toBeCloseTo(0.4, 2);
    expect(label.v).toBeCloseTo(0.4, 2);

    await page.getByTestId('label-size').fill('80');
    await page.getByTestId('label-size').dispatchEvent('change');
    expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(80);

    await page.keyboard.press('Escape'); // leave the text input
    await page.getByTestId('undo').click();
    expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(46);
    await page.getByTestId('redo').click();
    expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(80);
  });

  test('el texto se dibuja en el mapa y se puede seleccionar y arrastrar', async ({ page }) => {
    await openApp(page);
    const before = await compositePixel(page, 0.3, 0.6);
    await page.getByTestId('tool-label').click();
    await page.getByTestId('label-preset').selectOption('city');
    await clickMap(page, 0.3, 0.6);
    const after = await compositePixel(page, 0.3, 0.6);
    expect(after).not.toEqual(before); // the city dot
    await page.getByTestId('tool-select').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('label-text')).toHaveCount(0);
    // Select by clicking it, then drag.
    await clickMap(page, 0.3, 0.6);
    await expect(page.getByTestId('label-text')).toBeVisible();
    const a = await flatPoint(page, 0.3, 0.6);
    const b = await flatPoint(page, 0.35, 0.55);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
    const l = await appState<any>(page, 'app.project.layers[3].items[0]');
    expect(l.u).toBeCloseTo(0.35, 2);
    expect(l.v).toBeCloseTo(0.55, 2);
    // Delete with the keyboard.
    await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    await clickMap(page, 0.35, 0.55);
    await page.keyboard.press('Delete');
    expect(await appState<number>(page, 'app.project.layers[3].items.length')).toBe(0);
  });
});

test.describe('rutas', () => {
  test('dibuja una ruta con distancia y duración y se le pueden añadir giros', async ({ page }) => {
    await openApp(page);
    // Quarter of the equator in two straight legs.
    await drawPath(page, 'route', [[0.5, 0.5], [0.625, 0.5], [0.75, 0.5]]);
    const route = await appState<any>(page, 'app.project.layers[2].items[0]');
    expect(route.kind).toBe('route');
    expect(route.points).toHaveLength(3);
    const info = page.getByTestId('item-info');
    // π/2 · 6371 ≈ 10 008 km, on horse 60 km/day ≈ 167 days ≈ 5,6 months
    await expect(info).toContainText(/Distancia: 10\.0\d\d km/);
    await expect(info).toContainText('Duración: 5,6 meses');

    await page.getByTestId('route-mode').selectOption('flight');
    await expect(page.getByTestId('item-info')).toContainText('Duración: 20 días');
    await expect(page.getByTestId('route-speed')).toHaveValue('500');

    // Drag the first mid-point handle north to add a bend.
    const a = await flatPoint(page, 0.5625, 0.5);
    const b = await flatPoint(page, 0.5625, 0.35);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    const bent = await appState<any>(page, 'app.project.layers[2].items[0]');
    expect(bent.points).toHaveLength(4);
    expect(bent.points[1].v).toBeCloseTo(0.35, 2);
    await expect(page.getByTestId('item-info')).toContainText('Puntos: 4');
    const longer = await page.getByTestId('item-info').textContent();
    expect(Number(longer!.match(/Distancia: ([\d.]+)/)![1].replace(/\./g, ''))).toBeGreaterThan(10100);

    // Alt+click removes a vertex.
    const v = await flatPoint(page, 0.5625, 0.35);
    await page.keyboard.down('Alt');
    await page.mouse.click(v.x, v.y);
    await page.keyboard.up('Alt');
    expect(await appState<number>(page, 'app.project.layers[2].items[0].points.length')).toBe(3);
  });

  test('doble clic termina la ruta y Esc cancela un dibujo', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tool-route').click();
    await clickMap(page, 0.2, 0.3);
    const p = await flatPoint(page, 0.3, 0.35);
    await page.mouse.dblclick(p.x, p.y);
    expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(1);
    await expect(page.getByTestId('tool-select')).toHaveClass(/active/);
    await page.getByTestId('tool-route').click();
    await clickMap(page, 0.6, 0.3);
    await clickMap(page, 0.7, 0.3);
    await page.keyboard.press('Escape');
    expect(await appState<number>(page, 'app.editor.drawing.length')).toBe(0);
    expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(1);
  });

  test('una ruta puede cruzar el antimeridiano', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const app = (window as any).__app;
      app.editor.setTool('route');
      app.editor.addPoint({ u: 0.97, v: 0.5 });
      app.editor.addPoint({ u: 0.03, v: 0.5 });
      app.editor.finishDrawing();
    });
    const pts = await appState<any[]>(page, 'app.project.layers[2].items[0].points');
    expect(pts[1].u).toBeCloseTo(1.03);
    // 6% of the equator ≈ 2 402 km, not 94%.
    await expect(page.getByTestId('item-info')).toContainText(/Distancia: 2\.40\d km/);
  });
});

test.describe('regiones', () => {
  test('crea una región con superficie, transparente y con nombre', async ({ page }) => {
    await openApp(page);
    // Make "Continentes" active: new regions get the continent style.
    await page.getByTestId('layer').nth(3).locator('.layer-head > svg.ti').click();
    await drawPath(page, 'region', [[0.5, 0.5], [0.5 + 10 / 360, 0.5], [0.5 + 10 / 360, 0.5 - 10 / 180], [0.5, 0.5 - 10 / 180]]);
    const region = await appState<any>(page, 'app.project.layers[0].items[0]');
    expect(region.kind).toBe('region');
    expect(region.name).toMatch(/Continente/);
    // 10°×10° at the equator: R²·Δλ·sin(10°) ≈ 1 230 000 km²
    await expect(page.getByTestId('item-info')).toContainText(/Superficie: 1\.23\d\.\d{3} km²/);
    await page.getByTestId('region-name').fill('Tierras Altas');
    await page.getByTestId('region-name').press('Enter');
    await page.getByTestId('region-show-area').check();
    expect(await appState<boolean>(page, 'app.project.layers[0].items[0].showArea')).toBe(true);

    const filled = await compositePixel(page, 0.5 + 2 / 360, 0.5 - 2 / 180);
    await page.getByTestId('region-fill-opacity').fill('0');
    await page.getByTestId('region-fill-opacity').dispatchEvent('change');
    expect(await appState<number>(page, 'app.project.layers[0].items[0].fillOpacity')).toBe(0);
    const clear = await compositePixel(page, 0.5 + 2 / 360, 0.5 - 2 / 180);
    expect(clear).not.toEqual(filled);
  });

  test('cerrar haciendo clic en el primer punto y ocultar la capa', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tool-region').click();
    for (const [u, v] of [[0.2, 0.2], [0.3, 0.2], [0.3, 0.3], [0.2, 0.3]]) await clickMap(page, u, v);
    await clickMap(page, 0.2, 0.2);
    expect(await appState<number>(page, 'app.project.layers[1].items[0].points.length')).toBe(4);
    const shown = await compositePixel(page, 0.25, 0.25);
    const layer = page.locator('[data-testid="layer"][data-layer-type="regions"]').first();
    await layer.getByTestId('layer-visible').uncheck();
    const hidden = await compositePixel(page, 0.25, 0.25);
    expect(hidden).not.toEqual(shown);
    await page.getByTestId('undo').click();
    expect(await compositePixel(page, 0.25, 0.25)).toEqual(shown);
  });

  test('con muchos vértices se siguen pudiendo añadir puntos desde los intermedios', async ({ page }) => {
    await openApp(page);
    // A region with 60 vertices around a circle (like one from the magic wand).
    await page.evaluate(() => {
      const app = (window as any).__app;
      app.editor.setTool('region');
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        app.editor.addPoint({ u: 0.5 + 0.2 * Math.cos(a), v: 0.5 + 0.3 * Math.sin(a) }, app.flat);
      }
      app.editor.finishDrawing();
    });
    const region = 'app.project.layers[1].items[0]';
    expect(await appState<number>(page, `${region}.points.length`)).toBe(60);
    // The mid-point between the first two vertices, dragged outwards, becomes a new vertex.
    const [p0, p1] = await appState<Array<{ u: number; v: number }>>(page, `${region}.points.slice(0, 2)`);
    const a = await flatPoint(page, (p0.u + p1.u) / 2, (p0.v + p1.v) / 2);
    const b = await flatPoint(page, 0.75, (p0.v + p1.v) / 2);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    expect(await appState<number>(page, `${region}.points.length`)).toBe(61);
    expect(await appState<number>(page, `${region}.points[1].u`)).toBeCloseTo(0.75, 2);
  });

  test('con zoom se siguen viendo y moviendo los puntos de una región grande', async ({ page }) => {
    await openApp(page);
    // A wide region: its first point is far west, the zoom goes far east.
    await page.evaluate(() => {
      const app = (window as any).__app;
      app.editor.setTool('region');
      for (const q of [[0.1, 0.3], [0.9, 0.3], [0.9, 0.6], [0.1, 0.6]]) app.editor.addPoint({ u: q[0], v: q[1] }, app.flat);
      app.editor.finishDrawing();
    });
    const region = 'app.project.layers[1].items[0]';
    const view = (await page.getByTestId('flat-view').boundingBox())!;
    const at = async (u: number, v: number) => {
      const p = await page.evaluate(([u, v]) => (window as any).__app.flat.uvToScreen({ u, v }), [u, v]);
      return { x: view.x + p.x, y: view.y + p.y };
    };
    // Zoom in on the north-east corner (it stays where it is on screen).
    const corner = await at(0.9, 0.3);
    await page.evaluate(([x, y]) => (window as any).__app.flat.zoomAt(x, y, 5), [corner.x - view.x, corner.y - view.y]);
    expect(await appState<boolean>(page, 'app.flat.fitsWidth()')).toBe(false);
    // Its handle is still there: dragging it moves the corner, not the map.
    const ox = await appState<number>(page, 'app.flat.ox');
    await page.mouse.move(corner.x, corner.y);
    await page.mouse.down();
    await page.mouse.move(corner.x, corner.y + 60, { steps: 5 });
    await page.mouse.up();
    expect(await appState<number>(page, 'app.flat.ox')).toBe(ox);
    expect(await appState<number>(page, `${region}.points[1].v`)).toBeGreaterThan(0.31);
  });

  test('el nombre de una región se puede arrastrar a otro sitio y volver a centrar', async ({ page }) => {
    await openApp(page);
    await drawPath(page, 'region', [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [0.3, 0.5]]);
    const region = 'app.project.layers[1].items[0]';
    const points = await appState<unknown>(page, `${region}.points`);
    // The name starts in the middle; drag it to the lower left corner of the region.
    const from = await flatPoint(page, 0.4, 0.4);
    const to = await flatPoint(page, 0.34, 0.46);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 6, from.y + ((to.y - from.y) * i) / 6);
    await page.mouse.up();
    const offset = await appState<{ u: number; v: number }>(page, `${region}.labelOffset`);
    expect(offset.u).toBeCloseTo(-0.06, 2);
    expect(offset.v).toBeCloseTo(0.06, 2);
    // Only the name moved, not the region.
    expect(await appState<unknown>(page, `${region}.points`)).toEqual(points);
    await page.evaluate(() => (window as any).__app.editor.select(null));
    // Clicking on the name (now off the centre) selects the region again.
    await page.mouse.click(to.x, to.y);
    expect(await appState<string | null>(page, 'app.editor.selectedId')).toBe(await appState<string>(page, `${region}.id`));
    // It is saved with the project.
    const saved = await page.evaluate(() => JSON.parse((window as any).__app.snapshot()));
    expect(saved.layers[1].items[0].labelOffset).toEqual(offset);
    // Undo puts it back in the middle; redo moves it again; the button centres it.
    await page.getByTestId('undo').click();
    expect(await appState<unknown>(page, `${region}.labelOffset`)).toBeUndefined();
    await page.getByTestId('redo').click();
    expect(await appState<unknown>(page, `${region}.labelOffset`)).toEqual(offset);
    await page.evaluate(() => (window as any).__app.editor.select((window as any).__app.project.layers[1].items[0].id));
    await page.getByTestId('region-name-centre').click();
    expect(await appState<unknown>(page, `${region}.labelOffset`)).toBeUndefined();
  });
});

test.describe('regiones al desplazar el mapa', () => {
  /** Screen point where a map UV is drawn now (the copy the user sees). */
  const onScreen = async (page: import('@playwright/test').Page, u: number, v: number) => {
    const box = (await page.getByTestId('flat-view').boundingBox())!;
    const at = await page.evaluate(([u, v]) => (window as any).__app.flat.uvToScreen({ u, v }), [u, v]);
    return { x: box.x + at.x, y: box.y + at.y };
  };
  const drag = async (page: import('@playwright/test').Page, from: { x: number; y: number }, dx: number, dy = 0) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8);
    await page.mouse.up();
  };

  test('con el mapa ampliado, desplazarlo no lleva los puntos nuevos a otra copia del mapa', async ({ page }) => {
    await openApp(page);
    const box = (await page.getByTestId('flat-view').boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    // Zoomed in: the map is a bit wider than the screen and repeats sideways.
    await page.evaluate(([x, y]) => (window as any).__app.flat.zoomAt(x, y, 1.5), [box.width / 2, box.height / 2]);
    await page.getByTestId('tool-region').click();
    await page.mouse.click(box.x + 60, cy);
    const first = await appState<{ u: number; v: number }>(page, 'app.editor.drawing[0]');
    // Drag the map sideways a bit at a time until the first point is drawn on a copy of the
    // map other than the one a click there falls on (what used to send points a map away).
    let p = { x: 0, y: 0 };
    let found = false;
    for (let i = 0; i < 40 && !found; i++) {
      await drag(page, { x: cx - 50, y: cy + 80 }, 60);
      p = await onScreen(page, first.u, first.v);
      if (p.x < box.x + 20 || p.x > box.x + box.width - 80) continue;
      const clickU = await page.evaluate(([x, y]) => (window as any).__app.flat.screenToUV(x, y).u, [p.x - box.x, p.y - box.y]);
      found = Math.round(clickU - first.u) !== 0;
    }
    expect(found).toBe(true);
    // Two more points right next to the first one, where it is drawn now.
    await page.mouse.click(p.x + 40, p.y);
    await page.mouse.click(p.x + 40, p.y + 40);
    const pts = await appState<Array<{ u: number; v: number }>>(page, 'app.editor.drawing');
    expect(pts).toHaveLength(3);
    // All close together: none jumped a whole map width away.
    for (const q of pts) expect(Math.abs(q.u - first.u)).toBeLessThan(0.1);
  });

  test('con el mapa entero, girarlo entre clics mantiene la línea donde se ve', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tool-region').click();
    // A point near the right edge of the map…
    await clickMap(page, 0.9, 0.5);
    const first = await appState<{ u: number; v: number }>(page, 'app.editor.drawing[0]');
    // …turn the map so that point is now on the left half…
    const box = (await page.getByTestId('flat-view').boundingBox())!;
    await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, -box.width * 0.5);
    // …and click just to its right, where it is drawn now.
    const p = await onScreen(page, first.u, first.v);
    await page.mouse.click(p.x + 40, p.y);
    const pts = await appState<Array<{ u: number; v: number }>>(page, 'app.editor.drawing');
    expect(pts).toHaveLength(2);
    expect(pts[1].u - first.u).toBeGreaterThan(0);
    expect(pts[1].u - first.u).toBeLessThan(0.1);
  });
});

test.describe('escala y medición', () => {
  test('mide distancias, calibra la escala y cambia de unidades', async ({ page }) => {
    await openApp(page);
    await drawPath(page, 'measure', [[0.5, 0.5], [0.75, 0.5]], false);
    await expect(page.getByTestId('measure-result')).toContainText(/Recorrido: 10\.0\d\d km/);
    await page.getByTestId('calibrate-value').fill('5000');
    await page.getByTestId('calibrate').click();
    const radius = await appState<number>(page, 'app.project.settings.radiusKm');
    expect(radius).toBeCloseTo((5000 * 2) / Math.PI, 0);
    await expect(page.getByTestId('measure-result')).toContainText('5.000 km');

    await planetPanel(page);
    await page.getByTestId('unit').selectOption('mi');
    await expect(page.getByTestId('measure-result')).toContainText('mi');
    await expect(page.getByTestId('scale-info')).toContainText('mi');

    await page.getByTestId('unit').selectOption('custom');
    await page.getByTestId('custom-unit-name').fill('leguas élficas');
    await page.getByTestId('custom-unit-name').press('Enter');
    await page.getByTestId('custom-unit-km').fill('10');
    await page.getByTestId('custom-unit-km').press('Enter');
    await expect(page.getByTestId('measure-result')).toContainText('500 leguas élficas');

    await page.getByTestId('tab-props').click();
    await page.getByTestId('measure-to-route').click();
    expect(await appState<number>(page, 'app.project.layers[2].items.length')).toBe(1);
  });

  test('el radio cambia las distancias de las rutas', async ({ page }) => {
    await openApp(page);
    await drawPath(page, 'route', [[0.5, 0.5], [0.75, 0.5]]);
    await planetPanel(page);
    await page.getByTestId('radius').fill('3185.5');
    await page.getByTestId('radius').press('Enter');
    await expect(page.getByTestId('item-info')).toContainText(/Distancia: 5\.00\d km/);
  });
});

test.describe('globo', () => {
  test('cambia a vista de globo y permite editar sobre la esfera', async ({ page }) => {
    const errors = await openApp(page);
    await page.getByTestId('view-globe').click();
    await expect(page.getByTestId('globe-canvas')).toBeVisible();
    await expect(page.getByTestId('flat-view')).toBeHidden();
    // Centre of the globe faces longitude 0. Clicking there with the name tool puts a label near the equator.
    await page.getByTestId('tool-label').click();
    const box = (await page.getByTestId('globe-view').boundingBox())!;
    // Undo the default axial tilt so the centre is exactly (0°, 0°).
    await page.evaluate(() => (window as any).__app.globe.applySettings({ tilt: 0 }));
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const l = await appState<any>(page, 'app.project.layers[3].items[0]');
    expect(l.u).toBeCloseTo(0.5, 2);
    expect(l.v).toBeCloseTo(0.5, 2);
    // The globe renders something other than the background. The canvas keeps no copy of its
    // frame (no preserveDrawingBuffer), so it is drawn and read in the same task.
    const lit = await page.evaluate(() => {
      const globe = (window as any).__app.globe;
      globe.renderNow();
      const c = globe.renderer.domElement as HTMLCanvasElement;
      const t = document.createElement('canvas');
      t.width = c.width;
      t.height = c.height;
      const ctx = t.getContext('2d')!;
      ctx.drawImage(c, 0, 0);
      const d = ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data;
      return d[0] + d[1] + d[2];
    });
    expect(lit).toBeGreaterThan(40);
    await page.getByTestId('view-flat').click();
    await expect(page.getByTestId('flat-view')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('arrastrar el globo lo dibuja una sola vez por fotograma', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('view-globe').click();
    await expect(page.getByTestId('globe-canvas')).toBeVisible();
    // Count drawn globes and browser frames side by side.
    await page.evaluate(() => {
      const w = window as any;
      const g = w.__app.globe;
      w.__renders = 0;
      w.__ticks = 0;
      const draw = g.renderNow.bind(g);
      g.renderNow = () => {
        w.__renders++;
        draw();
      };
      const tick = () => {
        w.__ticks++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const before = await appState<number>(page, 'app.globe.controls.getAzimuthalAngle()');
    const box = (await page.getByTestId('globe-view').boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx - 100, cy);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(cx - 100 + i * 10, cy);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    // It glides to a stop, then stops drawing.
    await page.waitForTimeout(1500);
    const { renders, ticks } = await page.evaluate(() => ({ renders: (window as any).__renders, ticks: (window as any).__ticks }));
    // Each moving camera used to start one more drawing loop: dozens of draws per frame by the end.
    expect(renders).toBeGreaterThan(5);
    expect(renders).toBeLessThanOrEqual(ticks + 1);
    expect(await appState<number>(page, 'app.globe.controls.getAzimuthalAngle()')).toBeLessThan(before - 0.3);
  });

  test('dibuja una ruta sobre el globo', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('view-globe').click();
    await page.evaluate(() => (window as any).__app.globe.applySettings({ tilt: 0 }));
    const box = (await page.getByTestId('globe-view').boundingBox())!;
    await page.getByTestId('tool-route').click();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.click(cx - 80, cy);
    await page.mouse.click(cx + 80, cy - 40);
    await page.keyboard.press('Enter');
    const route = await appState<any>(page, 'app.project.layers[2].items[0]');
    expect(route.points).toHaveLength(2);
    expect(route.points[0].u).toBeLessThan(0.5);
    expect(route.points[1].u).toBeGreaterThan(0.5);
  });
});

test.describe('exportación', () => {
  test('descarga el mapa con las ediciones en PNG', async ({ page }) => {
    await openApp(page);
    await drawPath(page, 'route', [[0.2, 0.5], [0.4, 0.5]]);
    const [dl] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'export-map')]);
    expect(dl.suggestedFilename()).toBe('mi-mundo-mapa.png');
    const buf = await readFile((await dl.path())!);
    const { w, h } = pngSize(buf);
    expect(w).toBe(2048);
    expect(h).toBe(1024);
  });

  test('descarga una imagen del globo', async ({ page }) => {
    await openApp(page);
    const [dl] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'export-globe')]);
    expect(dl.suggestedFilename()).toBe('mi-mundo-globo.png');
    pngSize(await readFile((await dl.path())!));
  });

  test('crea un GIF animado con velocidad e inclinación', async ({ page }) => {
    await openApp(page);
    await planetPanel(page, 'Animación GIF');
    await page.getByTestId('gif-size').selectOption('256');
    await page.getByTestId('gif-speed').fill('180');
    await page.getByTestId('gif-speed').dispatchEvent('change');
    await page.getByTestId('gif-fps').fill('5');
    await page.getByTestId('gif-fps').dispatchEvent('change');
    await page.getByTestId('gif-tilt').fill('40');
    await page.getByTestId('gif-tilt').dispatchEvent('change');
    await expect(page.getByTestId('gif')).toContainText('10 fotogramas');
    await page.getByTestId('gif-create').click();
    await expect(page.getByTestId('gif-preview')).toBeVisible({ timeout: 30_000 });
    const opts = await appState<any>(page, 'app.gifOptions');
    expect(opts).toMatchObject({ size: 256, speed: 180, fps: 5, tilt: 40 });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('gif-download').click()]);
    expect(dl.suggestedFilename()).toBe('mi-mundo-planeta.gif');
    const buf = await readFile((await dl.path())!);
    expect(buf.subarray(0, 6).toString()).toBe('GIF89a');
    expect(buf.readUInt16LE(6)).toBe(256);
    expect(buf.readUInt16LE(8)).toBe(256);
    // Count image descriptors (frames) roughly via graphic control extensions.
    let frames = 0;
    for (let i = 0; i < buf.length - 1; i++) if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 0x04) frames++;
    expect(frames).toBe(10);
  });

  test('guarda y vuelve a abrir el proyecto', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tool-label').click();
    await clickMap(page, 0.6, 0.4);
    await page.getByTestId('label-text').fill('Puerto Niebla');
    await page.getByTestId('label-text').press('Enter');
    await drawPath(page, 'route', [[0.2, 0.5], [0.3, 0.45], [0.4, 0.5]]);
    await drawPath(page, 'region', [[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]]);
    await page.getByTestId('project-name').fill('Aetheria');
    await page.getByTestId('project-name').press('Enter');
    const [dl] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'save-project')]);
    expect(dl.suggestedFilename()).toBe('aetheria.globe.json');
    const json = await readFile((await dl.path())!, 'utf8');

    // Start a new map (the current one is autosaved, so reloading would bring it back).
    page.once('dialog', (d) => d.accept());
    await menuAction(page, 'new-project');
    await expect(page.getByTestId('project-name')).toHaveValue('Mi mundo');
    expect(await appState<number>(page, 'app.project.layers[3].items.length')).toBe(0);
    await page.getByTestId('project-input').setInputFiles({ name: 'aetheria.globe.json', mimeType: 'application/json', buffer: Buffer.from(json) });
    await expect(page.getByTestId('toast').last()).toContainText('Proyecto cargado');
    await expect(page.getByTestId('project-name')).toHaveValue('Aetheria');
    expect(await appState<string>(page, 'app.project.layers[3].items[0].text')).toBe('Puerto Niebla');
    expect(await appState<number>(page, 'app.project.layers[2].items[0].points.length')).toBe(3);
    expect(await appState<number>(page, 'app.project.layers[1].items.length')).toBe(1);
  });

  test('rechaza un proyecto inválido', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('project-input').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
    await expect(page.getByTestId('toast')).toHaveClass(/error/);
  });
});

test('se puede renombrar una capa haciendo clic y escribiendo', async ({ page }) => {
  await openApp(page);
  const layer = page.locator('[data-testid="layer"]').nth(2); // "Regiones", not active
  await expect(layer).not.toHaveClass(/active/);
  const name = layer.getByTestId('layer-name');
  await name.click();
  await expect(name).toBeFocused(); // the click must not rebuild the list
  await expect(layer).toHaveClass(/active/);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Reinos del Norte');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).__app.project.layers.map((l: any) => l.name))).toContain('Reinos del Norte');
  await expect(page.locator('[data-testid="layer"]').nth(2).getByTestId('layer-name')).toHaveValue('Reinos del Norte');
  // Typing letters in the name did not switch tools (V, T, R… are shortcuts).
  await expect(page.getByTestId('tool-select')).toHaveClass(/active/);
  // Escape cancels an edit; an empty name falls back to the type name.
  const n2 = page.locator('[data-testid="layer"]').nth(2).getByTestId('layer-name');
  await n2.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Otro');
  await page.keyboard.press('Escape');
  await expect(n2).toHaveValue('Reinos del Norte');
  await n2.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="layer"]').nth(2).getByTestId('layer-name')).toHaveValue('Regiones');
});
