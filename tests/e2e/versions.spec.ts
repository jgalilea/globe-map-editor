import { expect, test } from '@playwright/test';
import { answer, appState, makePng, menuAction, openApp } from './helpers';

const labels = (page: import('@playwright/test').Page) =>
  appState<string[]>(page, "app.project.layers.flatMap((l) => l.items).map((i) => i.text ?? i.name)");

test('versiones guardadas: guardar con nombre, volver a una y no perder lo de ahora', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.addLabelAt({ u: 0.3, v: 0.35 }, 'Aldmere');
    app.commit();
  });
  await menuAction(page, 'versions');
  await expect(page.getByTestId('versions-empty')).toBeVisible();
  await expect(page.getByTestId('version-name')).toBeFocused();
  await page.getByTestId('version-name').fill('antes de rehacer el sur');
  await page.getByTestId('version-name').press('Enter');
  await expect(page.getByTestId('version')).toHaveCount(1);
  await expect(page.getByTestId('version').first()).toContainText('1 elemento');
  await page.getByTestId('versions-close').click();

  // Change the map: another name and another picture.
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.addLabelAt({ u: 0.4, v: 0.35 }, 'Brisa');
    app.commit();
  });
  await page.getByTestId('file-input').setInputFiles({ name: 'm.png', mimeType: 'image/png', buffer: await makePng(page, 512, 256) });
  await expect.poll(() => appState<boolean>(page, '!!app.baseImageDataUrl')).toBe(true);
  expect(await labels(page)).toEqual(['Aldmere', 'Brisa']);

  await menuAction(page, 'versions');
  await page.getByTestId('version-restore').first().click();
  await expect(page.getByTestId('toast').last()).toContainText('antes de rehacer el sur');
  expect(await labels(page)).toEqual(['Aldmere']);
  // The generated planet it was drawn on comes back too.
  expect(await appState<boolean>(page, 'app.baseImageDataUrl === null')).toBe(true);
  // What was on screen is now a version of its own, at the top.
  await expect(page.getByTestId('version')).toHaveCount(2);
  await expect(page.getByTestId('version-title').first()).toHaveValue('Antes de volver a «antes de rehacer el sur»');
  await page.getByTestId('version-restore').first().click();
  await expect.poll(() => labels(page)).toEqual(['Aldmere', 'Brisa']);
  expect(await appState<boolean>(page, '!!app.baseImageDataUrl')).toBe(true);
  await expect(page.getByTestId('version')).toHaveCount(3);

  // Rename and delete; versions survive a reload.
  await page.getByTestId('version-title').last().fill('Primera');
  await page.getByTestId('version-title').last().press('Enter');
  await page.getByTestId('version-delete').first().click();
  await answer(page, true);
  await expect(page.getByTestId('version')).toHaveCount(2);
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await menuAction(page, 'versions');
  await expect(page.getByTestId('version')).toHaveCount(2);
  expect(await page.getByTestId('version-title').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['Antes de volver a «antes de rehacer el sur»', 'Primera']);
});

test('las versiones comparten la imagen del mapa y la borran con la última', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles({ name: 'm.png', mimeType: 'image/png', buffer: await makePng(page, 512, 256) });
  await expect.poll(() => appState<boolean>(page, '!!app.baseImageDataUrl')).toBe(true);
  const keys = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const req = indexedDB.open('globe-map-editor', 1);
          req.onsuccess = () => {
            const r = req.result.transaction('state').objectStore('state').getAllKeys();
            r.onsuccess = () => resolve((r.result as string[]).filter((k) => k.startsWith('version')).sort());
          };
        }),
    );
  await page.evaluate(async () => {
    const app = (window as any).__app;
    await app.versions.save('a');
    await app.versions.save('b');
  });
  let k = await keys();
  expect(k.filter((x) => x.startsWith('version-image:'))).toHaveLength(1);
  expect(k.filter((x) => x.startsWith('version:'))).toHaveLength(2);
  await menuAction(page, 'versions');
  await page.getByTestId('version-delete').first().click();
  await answer(page, true);
  await expect(page.getByTestId('version')).toHaveCount(1);
  expect((await keys()).filter((x) => x.startsWith('version-image:'))).toHaveLength(1);
  await page.getByTestId('version-delete').first().click();
  await answer(page, true);
  await expect(page.getByTestId('versions-empty')).toBeVisible();
  k = await keys();
  expect(k).toEqual(['versions']);
});
