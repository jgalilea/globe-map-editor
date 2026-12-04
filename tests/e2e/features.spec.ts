import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import { appState, clickMap, drawPath, flatPoint, makePng, menuAction, openApp, planetPanel } from './helpers';

/** RGBA at (x, y) of a PNG data URL, decoded in the browser. */
function pixelOf(page: Page, url: string, x: number, y: number): Promise<number[]> {
  return page.evaluate(
    async ([url, x, y]) => {
      const img = new Image();
      img.src = url as string;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return Array.from(ctx.getImageData(x as number, y as number, 1, 1).data);
    },
    [url, x, y],
  );
}

test('las rutas nuevas muestran el nombre, sin flecha ni distancia/duración', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'route', [[0.3, 0.5], [0.4, 0.45]]);
  const r = await appState<any>(page, 'app.project.layers[2].items[0]');
  expect(r).toMatchObject({ showName: true, arrow: false, showDistance: false, showDuration: false });
  // The numbers are still available in the properties panel.
  await expect(page.getByTestId('item-info')).toContainText('Distancia');
});

test('en el plano, las rutas y mediciones cruzan el mapa como se ven, sin salirse', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'route', [[0.1, 0.5], [0.9, 0.5]]);
  const pts = await appState<any[]>(page, 'app.project.layers[2].items[0].points');
  expect(pts[0].u).toBeCloseTo(0.1, 2);
  expect(pts[1].u).toBeCloseTo(0.9, 2);
  await drawPath(page, 'measure', [[0.05, 0.3], [0.95, 0.3]], false);
  const m = await appState<any[]>(page, 'app.editor.measure');
  expect(m[1].u).toBeCloseTo(0.95, 2);
  // 90 % of the 36° N parallel: 0,9 · 2π · 6371 · cos 36° ≈ 29 147 km
  await expect(page.getByTestId('measure-result')).toContainText(/Recorrido: 29\.1\d\d km/);
});

test('una ruta que cruza el borde se dibuja también por el otro lado y se puede editar allí', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.setTool('route');
    app.editor.addPoint({ u: 0.95, v: 0.5 });
    app.editor.addPoint({ u: 0.05, v: 0.4 }); // shortest way: crosses the edge → u = 1.05
    app.editor.finishDrawing();
  });
  expect(await appState<number>(page, 'app.project.layers[2].items[0].points[1].u')).toBeCloseTo(1.05);
  // The end point is visible on the left side of the map (copy -1): drag it from there.
  const box = (await page.getByTestId('flat-view').boundingBox())!;
  const at = await page.evaluate(() => {
    const f = (window as any).__app.flat;
    return { x: f.ox + 0.05 * f.mapW, y: f.oy + 0.4 * (f.mapW / 2), mapW: f.mapW };
  });
  await page.mouse.move(box.x + at.x, box.y + at.y);
  await page.mouse.down();
  await page.mouse.move(box.x + at.x + 0.02 * at.mapW, box.y + at.y, { steps: 5 });
  await page.mouse.up();
  expect(await appState<number>(page, 'app.project.layers[2].items[0].points[1].u')).toBeCloseTo(1.07, 2);
});

test('la imagen del globo se genera aunque se esté en vista plana', async ({ page }) => {
  await openApp(page);
  expect(await appState<string>(page, 'app.view')).toBe('flat');
  const url = await appState<string>(page, 'app.exports.globePngDataUrl(256)');
  const centre = await pixelOf(page, url, 128, 128);
  expect(centre[0] + centre[1] + centre[2]).toBeGreaterThan(60); // planet, not the dark background
  const [dl] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'export-globe')]);
  expect(dl.suggestedFilename()).toBe('mi-mundo-globo.png');
});

test('el globo indica dónde está el norte y puede mostrar el eje', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('view-globe').click();
  await page.evaluate(() => (window as any).__app.globe.applySettings({ tilt: 0 }));
  let info = await appState<any>(page, 'app.globe.northInfo()');
  expect(info.dir.y).toBeLessThan(-0.99); // north is straight up
  // Seen from above, the north pole mark is visible and the south one is not.
  await page.evaluate(() => {
    const g = (window as any).__app.globe;
    g.camera.position.set(0, 2.5, 2.5);
    g.controls.update();
  });
  info = await appState<any>(page, 'app.globe.northInfo()');
  expect(info.north).not.toBeNull();
  expect(info.south).toBeNull();
  await page.evaluate(() => (window as any).__app.globe.applySettings({ tilt: 90 }));
  await page.waitForTimeout(50);
  info = await appState<any>(page, 'app.globe.northInfo()');
  expect(Math.abs(info.dir.x)).toBeGreaterThan(0.99); // lying on its side

  await planetPanel(page, 'Globo');
  await expect(page.getByTestId('globe-north')).toBeChecked();
  await expect(page.getByTestId('globe-axis')).not.toBeChecked();
  await page.evaluate(() => (window as any).__app.globe.applySettings({ tilt: 0 }));
  const top = (url: string) => pixelOf(page, url, 200, 31);
  const without = await top(await appState<string>(page, 'app.exports.globePngDataUrl(400)'));
  await page.getByTestId('globe-axis').check();
  expect(await appState<boolean>(page, 'app.globe.settings.showAxis')).toBe(true);
  const withAxis = await top(await appState<string>(page, 'app.exports.globePngDataUrl(400)'));
  expect(withAxis).not.toEqual(without);
  expect(withAxis[0]).toBeGreaterThan(withAxis[2]); // red north half
});

test('el GIF generado se puede eliminar', async ({ page }) => {
  await openApp(page);
  await planetPanel(page, 'Animación GIF');
  await page.getByTestId('gif-size').selectOption('256');
  await page.getByTestId('gif-speed-value').fill('180');
  await page.getByTestId('gif-speed-value').press('Enter');
  await page.getByTestId('gif-fps-value').fill('5');
  await page.getByTestId('gif-fps-value').press('Enter');
  await page.getByTestId('gif-create').click();
  await expect(page.getByTestId('gif-preview')).toBeVisible({ timeout: 30_000 });
  page.once('dialog', (d) => void d.dismiss());
  await page.getByTestId('gif-delete').click();
  await expect(page.getByTestId('gif-preview')).toBeVisible(); // cancelled
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('gif-delete').click();
  await expect(page.getByTestId('gif-preview')).toHaveCount(0);
  await expect(page.getByTestId('gif-download')).toHaveCount(0);
  expect(await appState<unknown>(page, 'app.gifPanel.lastGif')).toBeNull();
  await expect(page.getByTestId('gif-create')).toBeVisible();
});

test('los sliders aceptan un valor exacto', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('tool-label').click();
  await clickMap(page, 0.5, 0.5);
  await page.getByTestId('label-size-value').fill('77');
  await page.getByTestId('label-size-value').press('Enter');
  expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(77);
  await expect(page.getByTestId('label-size')).toHaveValue('77');
  // Arrow keys step the value.
  await page.getByTestId('label-size-value').press('ArrowUp');
  await page.getByTestId('label-size-value').dispatchEvent('change');
  expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(78);
  // Values beyond the limits are clamped.
  await page.getByTestId('label-size-value').fill('9999');
  await page.getByTestId('label-size-value').press('Enter');
  expect(await appState<number>(page, 'app.project.layers[3].items[0].size')).toBe(140);
  // The slider still updates the box.
  await page.getByTestId('label-size').fill('30');
  await expect(page.getByTestId('label-size-value')).toHaveValue('30');
  // Layer opacity in %.
  const layer = page.getByTestId('layer').first();
  await layer.getByTestId('layer-opacity-value').fill('40');
  await layer.getByTestId('layer-opacity-value').press('Enter');
  expect(await appState<number>(page, 'app.project.layers[3].opacity')).toBeCloseTo(0.4);
});

test('la escala se puede personalizar', async ({ page }) => {
  await openApp(page);
  const corner = () => page.evaluate(() => {
    const c = (window as any).__app.exports.mapCanvas(2048) as HTMLCanvasElement;
    return Array.from(c.getContext('2d')!.getImageData(16, c.height - 16, 1, 1).data);
  });
  const withBox = await corner();
  await planetPanel(page);
  await page.getByTestId('scale-background').uncheck();
  expect(await appState<boolean>(page, 'app.project.settings.scaleBackground')).toBe(false);
  expect(await corner()).not.toEqual(withBox);
  await page.getByTestId('scale-position').selectOption('top-right');
  await page.getByTestId('scale-size-value').fill('2');
  await page.getByTestId('scale-size-value').press('Enter');
  await page.getByTestId('scale-segments-value').fill('6');
  await page.getByTestId('scale-segments-value').press('Enter');
  await page.getByTestId('scale-note').uncheck();
  expect(await appState<any>(page, 'app.project.settings')).toMatchObject({
    scalePosition: 'top-right',
    scaleSize: 2,
    scaleSegments: 6,
    scaleNote: false,
  });
  await page.getByTestId('show-scale').uncheck();
  await expect(page.getByTestId('scale-background')).toHaveCount(0);
  // Undo brings the scale back.
  await page.getByTestId('undo').click();
  expect(await appState<boolean>(page, 'app.project.settings.showScale')).toBe(true);
});

test('la varita crea una región que sigue los bordes de la imagen', async ({ page }) => {
  await openApp(page);
  // Green rectangle at u 0.25–0.5, v 0.25–0.75 on blue.
  const png = await makePng(page, 800, 400);
  await page.getByTestId('file-input').setInputFiles({ name: 'mapa.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByTestId('toast').first()).toBeVisible();
  await page.keyboard.press('w');
  await expect(page.getByTestId('wand-options')).toBeVisible();
  await clickMap(page, 0.4, 0.5);
  const region = await appState<any>(page, 'app.editor.selected');
  expect(region.kind).toBe('region');
  expect(region.points).toHaveLength(4);
  const us = region.points.map((p: any) => p.u);
  const vs = region.points.map((p: any) => p.v);
  expect(Math.min(...us)).toBeCloseTo(0.25, 2);
  expect(Math.max(...us)).toBeCloseTo(0.5, 2);
  expect(Math.min(...vs)).toBeCloseTo(0.25, 2);
  expect(Math.max(...vs)).toBeCloseTo(0.75, 2);
  // Clicking the sea with a huge tolerance selects everything → refused with a hint.
  await page.getByTestId('wand-tolerance').fill('255');
  await clickMap(page, 0.8, 0.5);
  await expect(page.getByTestId('toast').last()).toContainText('tolerancia');
});

test('los iconos son de Tabler (SVG), sin emojis', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('tool-route').click();
  await planetPanel(page, 'Animación GIF');
  const text = await page.locator('#app').innerText();
  expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  for (const id of ['upload', 'view-flat', 'view-globe', 'tool-select', 'tool-wand', 'undo', 'gif-create', 'fit-view', 'help']) {
    await expect(page.getByTestId(id).locator('svg.ti')).toHaveCount(1);
  }
  // Menu actions have their icon too.
  for (const [menu, ids] of [['file-menu', ['new-project', 'save-project', 'random-planet']], ['export-menu', ['export-map', 'export-gif']]] as const) {
    await page.getByTestId(menu).click();
    for (const id of ids) await expect(page.getByTestId(id).locator('svg.ti')).toHaveCount(1);
    expect(await page.getByTestId(`${menu}-list`).innerText()).not.toMatch(/\p{Extended_Pictographic}/u);
    await page.keyboard.press('Escape');
  }
  expect(await page.locator('svg.ti[data-icon="route"]').count()).toBeGreaterThan(0);
});

test('el mapa se exporta como SVG: capas en grupos, textos como texto, igual que el PNG', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    const castle = app.editor.addLabelAt({ u: 0.3, v: 0.3 }, 'Aldmere');
    castle.marker = 'castle';
    // Bent names and a name along a route: letter by letter, each turned.
    const sea = app.editor.addLabelAt({ u: 0.7, v: 0.7 }, 'Mar Curvo');
    sea.curve = 60;
    sea.size = 40;
    app.editor.setTool('route');
    for (const q of [[0.3, 0.3], [0.45, 0.5], [0.62, 0.42]]) app.editor.addPoint({ u: q[0], v: q[1] }, app.flat);
    app.editor.finishDrawing();
    app.editor.setTool('route');
    for (const q of [[0.1, 0.6], [0.2, 0.7], [0.3, 0.65], [0.35, 0.8]]) app.editor.addPoint({ u: q[0], v: q[1] }, app.flat);
    const river = app.editor.finishDrawing();
    river.name = 'Rio';
    river.nameAlong = true;
    app.project.settings.grid = true;
    app.commit();
  });
  const [dl] = await Promise.all([page.waitForEvent('download'), menuAction(page, 'export-svg')]);
  expect(dl.suggestedFilename()).toBe('mi-mundo-mapa.svg');
  const svg = (await fs.readFile((await dl.path())!)).toString();
  expect(svg).toMatch(/^<\?xml/);
  // The base image, the grid, each visible layer and the scale, as Inkscape layers.
  for (const name of ['Mapa', 'Cuadrícula', 'Nombres', 'Rutas', 'Regiones', 'Escala']) expect(svg).toContain(`inkscape:label="${name}"`);
  expect(svg).toContain('<image href="data:image/jpeg;base64,');
  // Text is text, the halo and the fill in one element; the castle icon is a path.
  expect(svg).toMatch(/<text [^>]*paint-order="stroke"[^>]*>Aldmere<\/text>/);
  expect(svg).toMatch(/<text [^>]*>Ruta 1[^<]*<\/text>/);
  // Bent text: each letter is a text of its own, the halos first so none covers a neighbour.
  expect((svg.match(/<text [^>]*>C<\/text>/g) ?? []).length).toBe(2);
  expect((svg.match(/<text [^>]*>R<\/text>/g) ?? []).length).toBe(2);
  expect((svg.match(/transform="matrix\([^"]*\)" fill="none" stroke=/g) ?? []).length).toBeGreaterThan(0);
  // It is valid SVG, and drawn it looks like the PNG export.
  const diff = await page.evaluate(async (text) => {
    const app = (window as any).__app;
    const png = app.exports.mapCanvas(1024) as HTMLCanvasElement;
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    await img.decode();
    // Compared at a quarter of the size: thin lines and text are antialiased a little differently.
    const small = (src: HTMLCanvasElement) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(src, 0, 0, c.width, c.height);
      return ctx.getImageData(0, 0, c.width, c.height).data;
    };
    // The SVG drawn at full size first, then both made small the same way.
    const full = document.createElement('canvas');
    full.width = png.width;
    full.height = png.height;
    full.getContext('2d')!.drawImage(img, 0, 0, full.width, full.height);
    const a = small(full);
    const b = small(png);
    // Average difference per colour channel (0–255).
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    return sum / ((a.length / 4) * 3);
  }, svg);
  // About 2.5 is the JPEG noise of the embedded image; something missing or misplaced gives tens.
  expect(diff).toBeLessThan(6);
});

test('nombres en arco y texto que sigue una ruta', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('tool-label').click();
  const at = await flatPoint(page, 0.5, 0.5);
  await page.mouse.click(at.x, at.y);
  const area = async () =>
    page.evaluate(() => {
      const a = (window as any).__app;
      const l = a.editor.selected;
      const W = a.compositeWidth();
      const c = a.composite.getContext('2d').getImageData(l.u * W - 150, l.v * (W / 2) - 60, 300, 120).data;
      let sum = 0;
      for (let i = 0; i < c.length; i += 4) sum += c[i] * 3 + c[i + 1] * 5 + c[i + 2] * 7;
      return sum;
    });
  const straight = await area();
  await page.getByTestId('label-curve').fill('100');
  expect(await appState<number>(page, 'app.editor.selected.curve')).toBe(100);
  expect(await area()).not.toBe(straight);
  // Bent into half a circle, its ends hang well below the anchor: clicking there still picks it.
  const picked = await page.evaluate(() => {
    const a = (window as any).__app;
    const l = a.editor.selected;
    const p = a.flat.uvToScreen(l);
    const k = a.flat.mapW / a.compositeWidth();
    const size = l.size * (a.compositeWidth() / 2048) * k;
    const below = { x: p.x, y: p.y + size * 1.6 };
    return a.editor.hitItem(a.flat, below, a.flat.screenToUV(below.x, below.y))?.id === l.id;
  });
  expect(picked).toBe(true);
  // A route's name can follow the line.
  await page.keyboard.press('Escape');
  await drawPath(page, 'route', [[0.2, 0.3], [0.3, 0.4], [0.4, 0.35]]);
  await expect(page.getByTestId('route-name-along')).not.toBeChecked();
  await page.getByTestId('route-name-along').check();
  expect(await appState<boolean>(page, 'app.editor.selected.nameAlong')).toBe(true);
  // Kept through save and undo.
  await page.keyboard.press('Control+z');
  expect(await appState<boolean>(page, 'app.editor.selected?.nameAlong ?? false')).toBe(false);
  await page.keyboard.press('Control+y');
  expect(await appState<boolean>(page, 'app.project.layers.flatMap(l => l.items).find(i => i.kind === "route").nameAlong')).toBe(true);
});
