import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { appState, clickMap, openApp } from './helpers';

/** Any TrueType font installed on the machine, served as if it came from Google. */
function findTtf(dir = '/usr/share/fonts'): string | null {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      const found = findTtf(p);
      if (found) return found;
    } else if (/\.ttf$/i.test(name)) return p;
  }
  return null;
}

/** Fakes Google Fonts: known families get a stylesheet and a font file; others a 400. */
async function fakeGoogleFonts(page: Page, known: string[]): Promise<string[]> {
  const asked: string[] = [];
  const ttf = readFileSync(findTtf()!);
  await page.context().route('https://fonts.googleapis.com/**', (route) => {
    const family = new URL(route.request().url()).searchParams.get('family')!.split(':')[0];
    asked.push(family);
    if (!known.includes(family)) return route.fulfill({ status: 400, body: 'not found' });
    const css = ['normal', 'italic']
      .map((style) => `@font-face { font-family: '${family}'; font-style: ${style}; font-weight: 400 700; src: url(https://fonts.gstatic.com/s/test/${encodeURIComponent(family)}.ttf) format('truetype'); }`)
      .join('\n');
    return route.fulfill({ status: 200, contentType: 'text/css', body: css, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.context().route('https://fonts.gstatic.com/**', (route) => route.fulfill({ status: 200, contentType: 'font/ttf', body: ttf, headers: { 'access-control-allow-origin': '*' } }));
  return asked;
}

const label = (page: Page) => appState<any>(page, 'app.project.layers.flatMap(l => l.items).find(i => i.kind === "label")');

async function placeLabel(page: Page): Promise<void> {
  await page.getByTestId('tool-label').click();
  await clickMap(page, 0.4, 0.4);
  await page.getByTestId('label-text').fill('Puerto Brisa');
  await page.getByTestId('label-text').press('Enter');
}

test('elige una fuente de Google Fonts de la lista y se dibuja con ella', async ({ page }) => {
  const errors = await openApp(page);
  const asked = await fakeGoogleFonts(page, ['Cinzel']);
  await placeLabel(page);
  await page.getByTestId('label-font').selectOption({ label: 'Cinzel' });
  await expect(page.getByTestId('font-status')).toContainText('se guarda para usarla sin conexión');
  expect((await label(page)).font).toBe('"Cinzel", serif');
  expect(asked).toContain('Cinzel');
  expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Cinzel' && f.status === 'loaded'))).toBe(true);
  // Basic fonts need no download and the reset button brings back the default.
  await page.getByTestId('font-reset').click();
  expect((await label(page)).font).toBe('Georgia, serif');
  expect(errors.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
});

test('escribe el nombre de otra fuente de Google Fonts', async ({ page }) => {
  await openApp(page);
  await fakeGoogleFonts(page, ['Lobster']);
  await placeLabel(page);
  await page.getByTestId('label-font').selectOption('__other__');
  await expect(page.getByTestId('font-other-name')).toBeVisible();
  // Unsafe names are refused before asking Google.
  await page.getByTestId('font-other-name').fill('Bad"; x');
  await page.getByTestId('font-other-use').click();
  await expect(page.getByTestId('font-status')).toContainText('solo letras');
  // A family Google does not have.
  await page.getByTestId('font-other-name').fill('No Existe');
  await page.getByTestId('font-other-use').click();
  await expect(page.getByTestId('font-status')).toContainText('No se pudo cargar');
  expect((await label(page)).font).toBe('Georgia, serif');
  // A real one.
  await page.getByTestId('font-other-name').fill('  Lobster ');
  await page.getByTestId('font-other-name').press('Enter');
  await expect(page.getByTestId('font-status')).toContainText('«Lobster» viene de Google Fonts');
  expect((await label(page)).font).toBe('"Lobster", serif');
  await expect(page.getByTestId('label-font').locator('option:checked')).toHaveText('Lobster');
});

test('al abrir un proyecto descarga sus fuentes de Google', async ({ page }) => {
  await openApp(page);
  const asked = await fakeGoogleFonts(page, ['MedievalSharp']);
  const file = {
    app: 'globe-map-editor',
    image: null,
    seed: 4,
    project: { layers: [{ type: 'labels', items: [{ kind: 'label', u: 0.5, v: 0.5, text: 'Reino', font: '"MedievalSharp", serif', marker: 'castle' }] }] },
  };
  await page.getByTestId('project-input').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect.poll(() => asked).toContain('MedievalSharp');
  await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'MedievalSharp' && f.status === 'loaded'))).toBe(true);
});

test('los nombres tienen símbolos de mapa agrupados por temática en un desplegable', async ({ page }) => {
  await openApp(page);
  await placeLabel(page);
  const menu = page.getByTestId('label-marker');
  const groups = await menu.locator('optgroup').evaluateAll((gs) => gs.map((g) => (g as HTMLOptGroupElement).label));
  expect(groups).toEqual(['Básicos', 'Fantasía y medieval', 'Moderno', 'Ciencia ficción', 'Naturaleza', 'Mapa y general']);
  const inGroup = (g: string) => menu.locator(`optgroup[label="${g}"] option`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(await inGroup('Fantasía y medieval')).toContain('sailboat');
  expect(await inGroup('Moderno')).toContain('ship');
  expect(await inGroup('Ciencia ficción')).toContain('rocket');
  expect(await inGroup('Mapa y general')).toEqual(expect.arrayContaining(['port', 'bridge', 'store']));
  // Every option shows its icon next to the name.
  expect(await menu.locator('option').count()).toBe(73);
  expect(await menu.locator('option svg.marker-icon').count()).toBe(73);
  await menu.selectOption('port');
  expect((await label(page)).marker).toBe('port');
  await expect(menu.locator('selectedcontent')).toContainText('Puerto');
  // The icon is drawn on the map: the pixels left of the text change between symbols.
  const sample = () =>
    page.evaluate(() => {
      const app = (window as any).__app;
      app.renderCompositeNow();
      const l = app.project.layers.flatMap((x: any) => x.items).find((i: any) => i.kind === 'label');
      const W = app.composite.width;
      const H = app.composite.height;
      const d = app.composite.getContext('2d').getImageData(Math.round(l.u * W) - 20, Math.round(l.v * H) - 20, 40, 40).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
      return sum;
    });
  const withPort = await sample();
  await menu.selectOption('bridge');
  const withBridge = await sample();
  await menu.selectOption('none');
  const withNone = await sample();
  expect(withPort).not.toBe(withNone);
  expect(withBridge).not.toBe(withPort);
  // Undo goes back to the bridge.
  await page.getByTestId('undo').click();
  expect((await label(page)).marker).toBe('bridge');
});

test('una fuente de Google ya usada funciona sin conexión', async ({ page, context }) => {
  await openApp(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await fakeGoogleFonts(page, ['Cinzel']);
  await placeLabel(page);
  await page.getByTestId('label-font').selectOption({ label: 'Cinzel' });
  await expect(page.getByTestId('font-status')).toContainText('se guarda para usarla sin conexión');
  await page.waitForTimeout(800);
  await page.evaluate(() => (window as any).__app.autosave.saved);
  // From now on Google is unreachable: only the service worker's copy can be used.
  await context.unrouteAll();
  let network = 0;
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => {
    network++;
    return route.abort();
  });
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  expect((await label(page)).font).toBe('"Cinzel", serif');
  await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Cinzel' && f.status === 'loaded'))).toBe(true);
  expect(network).toBe(0);
  await context.setOffline(false);
});

test('los desplegables del panel derecho no se salen de la ventana', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openApp(page);
  await placeLabel(page);
  const supported = await page.evaluate(() => CSS.supports('appearance', 'base-select'));
  test.skip(!supported, 'Navegador sin <select> personalizable: usa su menú nativo');
  for (const id of ['label-font', 'label-marker']) {
    await page.getByTestId(id).click();
    const picker = await page.getByTestId(id).evaluate((s) => {
      const opts = [...(s as HTMLSelectElement).options].map((o) => o.getBoundingClientRect()).filter((r) => r.width > 0);
      return { shown: opts.length, left: Math.min(...opts.map((r) => r.left)), right: Math.max(...opts.map((r) => r.right)), top: Math.min(...opts.map((r) => r.top)) };
    });
    expect(picker.shown).toBeGreaterThan(5);
    expect(picker.left).toBeGreaterThanOrEqual(0);
    expect(picker.right).toBeLessThanOrEqual(1400);
    expect(picker.top).toBeGreaterThanOrEqual(0);
    await page.mouse.click(700, 880);
  }
});

test('las regiones también eligen la fuente de su nombre, y se recarga al abrir el proyecto', async ({ page }) => {
  await openApp(page);
  const asked = await fakeGoogleFonts(page, ['Cinzel']);
  await page.getByTestId('tool-region').click();
  for (const [u, v] of [[0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [0.3, 0.5]]) await clickMap(page, u, v);
  await page.keyboard.press('Enter');
  const region = () => appState<any>(page, 'app.project.layers.flatMap(l => l.items).find(i => i.kind === "region")');
  expect((await region()).font).toBe('Georgia, serif');
  // The name is drawn in the middle of the region: its pixels change with the font.
  const namePixels = () =>
    page.evaluate(() => {
      const c = (window as any).__app.composite as HTMLCanvasElement;
      return Array.from(c.getContext('2d')!.getImageData(c.width * 0.36, c.height * 0.38, c.width * 0.08, c.height * 0.04).data).join(',');
    });
  const before = await namePixels();
  await page.getByTestId('label-font').selectOption({ label: 'Cinzel' });
  await expect(page.getByTestId('font-status')).toContainText('se guarda para usarla sin conexión');
  expect((await region()).font).toBe('"Cinzel", serif');
  expect(asked).toContain('Cinzel');
  await expect.poll(namePixels).not.toBe(before);
  // Saved with the project; opening it loads the font again (from the copy kept offline).
  const json = await page.evaluate(() => (window as any).__app.snapshot());
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await page.evaluate((j) => (window as any).__app.openProjectText(JSON.stringify({ app: 'globe-map-editor', image: null, seed: 3, project: JSON.parse(j) })), json);
  expect((await region()).font).toBe('"Cinzel", serif');
  await expect
    .poll(() => page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Cinzel' && f.status === 'loaded')))
    .toBe(true);
});
