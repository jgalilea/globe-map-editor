import { expect, test, type Page } from '@playwright/test';
import { appState, clickMap, drawPath, openApp } from './helpers';

/** Every text a user can read: page text, tooltips, placeholders and menu options. */
function visibleTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [document.body.innerText, document.title];
    for (const el of document.querySelectorAll<HTMLElement>('[title], [placeholder], [aria-label]')) {
      for (const a of ['title', 'placeholder', 'aria-label']) {
        const v = el.getAttribute(a);
        if (v) out.push(v);
      }
    }
    for (const o of document.querySelectorAll('option, optgroup')) out.push((o as HTMLOptionElement).label || o.textContent || '');
    return out;
  });
}

/** Spanish leftovers: accented letters, ¿¡ and very common Spanish words. */
const SPANISH = /[ñáéíóú¿¡]|\b(de|del|la|las|el|los|para|con|una|clic|mapa|capa|ruta|región|nombre|borrar|guardar)\b/i;

test('la interfaz entera en inglés', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  await expect(page.getByTestId('upload')).toHaveText('Upload map');
  await expect(page.getByTestId('language')).toHaveValue('en');
  // Open every panel and create one item of each kind so their forms are on screen.
  for (const s of await page.locator('summary').all()) {
    if (!(await s.evaluate((el) => (el.parentElement as HTMLDetailsElement).open))) await s.click();
  }
  const leftovers: string[] = [];
  const check = async (where: string) => {
    for (const text of await visibleTexts(page)) {
      for (const line of text.split('\n')) {
        // Font family names (e.g. "Uncial Antiqua"), the language menu ("Español") and the Del key are not Spanish leftovers.
        if (SPANISH.test(line) && !/Garamond|Antiqua|Almendra|Macondo|^Español$|^Del\b/.test(line)) leftovers.push(`${where}: ${line}`);
      }
    }
  };
  await check('start');
  await page.getByTestId('tool-label').click();
  await clickMap(page, 0.3, 0.4);
  await check('label');
  await drawPath(page, 'route', [[0.4, 0.5], [0.5, 0.45], [0.6, 0.5]]);
  await page.getByTestId('route-show-distance').check();
  await page.getByTestId('route-show-duration').check();
  await check('route');
  await drawPath(page, 'region', [[0.2, 0.6], [0.3, 0.6], [0.25, 0.7]]);
  await check('region');
  await page.getByTestId('tool-measure').click();
  await clickMap(page, 0.1, 0.2);
  await clickMap(page, 0.2, 0.3);
  await check('measure');
  await page.getByTestId('tool-wand').click();
  await check('wand');
  expect([...new Set(leftovers)]).toEqual([]);
  // Text drawn on the map is in English too: default layer names, distance labels.
  expect(await appState<string[]>(page, 'app.project.layers.map(l => l.name)')).toEqual(['Continents', 'Regions', 'Routes', 'Names']);
  expect(await page.getByTestId('item-info').innerText()).toMatch(/Area: \d{1,3}(,\d{3})+ km²/);
  await context.close();
});

test('cambia de idioma sin perder el trabajo', async ({ page }) => {
  await openApp(page);
  await drawPath(page, 'route', [[0.4, 0.5], [0.5, 0.45]]);
  await page.getByTestId('route-name').fill('Camino Real');
  await page.getByTestId('route-name').press('Enter');
  await page.getByTestId('language').selectOption('en');
  await page.waitForFunction(() => (window as any).__app?.isReady && document.documentElement.lang === 'en');
  await expect(page.getByTestId('upload')).toHaveText('Upload map');
  const p = await appState<any>(page, 'app.project');
  // Default names follow the language; the user's own names are kept.
  expect(p.name).toBe('My world');
  expect(p.layers.map((l: any) => l.name)).toEqual(['Continents', 'Regions', 'Routes', 'Names']);
  expect(p.layers[2].items[0].name).toBe('Camino Real');
  // The choice is remembered.
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await expect(page.getByTestId('view-globe')).toHaveText('Globe');
  await page.getByTestId('language').selectOption('es');
  await page.waitForFunction(() => (window as any).__app?.isReady && document.documentElement.lang === 'es');
  await expect(page.getByTestId('upload')).toHaveText('Subir mapa');
  expect(await appState<string>(page, 'app.project.name')).toBe('Mi mundo');
});
