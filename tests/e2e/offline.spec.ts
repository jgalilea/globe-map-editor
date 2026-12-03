import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appState, drawPath, openApp } from './helpers';

test('funciona sin conexión tras la primera visita (service worker)', async ({ page, context }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.state;
  });
  // Wait until the service worker controls the page (clients.claim).
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await expect(page.getByTestId('layer')).toHaveCount(4);
  await drawPath(page, 'route', [[0.5, 0.5], [0.75, 0.5]]);
  await expect(page.getByTestId('item-info')).toContainText('Distancia');
  await page.getByTestId('view-globe').click();
  await expect(page.getByTestId('globe-canvas')).toBeVisible();
  await context.setOffline(false);
});

test('la versión de un solo archivo funciona abierta desde disco (file://)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(pathToFileURL(resolve('dist/globe-map-editor-offline.html')).href);
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await expect(page.getByTestId('layer')).toHaveCount(4);
  await page.getByTestId('tool-label').click();
  const box = (await page.getByTestId('flat-view').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await appState<number>(page, 'app.project.layers[3].items.length')).toBe(1);
  await page.getByTestId('view-globe').click();
  await expect(page.getByTestId('globe-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('no carga nada de otros dominios', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && !url.protocol.startsWith('data') && !url.protocol.startsWith('blob')) external.push(r.url());
  });
  await openApp(page);
  await page.getByTestId('view-globe').click();
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
});

test('tiene manifest PWA y vista previa para compartir', async ({ page, request }) => {
  await page.goto('/');
  const meta = (sel: string) => page.locator(sel).getAttribute('content');
  expect(await meta('meta[property="og:title"]')).toContain('Globe Map Editor');
  expect(await meta('meta[property="og:image"]')).toMatch(/^https:\/\/.+\/og-image\.png$/);
  expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
  const og = await request.get('/og-image.png');
  expect(og.ok()).toBe(true);
  const png = await og.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await request.get('/' + icon.src)).ok()).toBe(true);
  expect(manifest.icons.some((i: { sizes: string }) => i.sizes === '512x512')).toBe(true);
  expect(manifest.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
});
