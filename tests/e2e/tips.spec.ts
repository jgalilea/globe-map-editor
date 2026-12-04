import { expect, test } from '@playwright/test';
import { appState, openApp } from './helpers';

/** Lets the next tip show without waiting the minutes between two. */
const skipGap = (page: import('@playwright/test').Page) => page.evaluate(() => ((window as any).__app.tips.lastShown = -Infinity));

test('consejos de primera vez: uno cada vez, una sola vez, y se pueden apagar', async ({ page }) => {
  await openApp(page, { tips: true });
  const tip = page.getByTestId('tip');
  await expect(tip).toBeHidden();
  // Drawing a route: the magnet.
  await page.getByTestId('tool-route').click();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('(imán)');
  await expect(tip).toHaveAttribute('data-tip', 'snap');
  // Another one does not come straight after (nor on top).
  await page.getByTestId('tool-region').click();
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.setTool('select');
    app.editor.select(app.editor.addLabelAt({ u: 0.3, v: 0.3 }, 'Aldmere').id);
  });
  await expect(tip).toHaveAttribute('data-tip', 'snap');
  await page.getByTestId('tip-close').click();
  await expect(tip).toBeHidden();
  // Later, selecting a name: the curve.
  await skipGap(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.select(null);
    app.editor.select(app.project.layers.flatMap((l: any) => l.items)[0].id);
  });
  await expect(tip).toHaveAttribute('data-tip', 'curve');
  await page.getByTestId('tip-close').click();
  // Seen ones never come back.
  await skipGap(page);
  await page.getByTestId('tool-route').click();
  await expect(tip).toBeHidden();
  // "No more tips": off for good, also after a reload.
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.setTool('select');
    app.editor.select(null);
    app.editor.labelPreset = 'city';
    for (let i = 0; i < 3; i++) app.editor.addLabelAt({ u: 0.1 + i * 0.1, v: 0.6 }, `C${i}`);
    app.commit();
  });
  await skipGap(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.editor.select(app.project.layers.flatMap((l: any) => l.items).at(-1).id);
  });
  await expect(tip).toHaveAttribute('data-tip', 'style');
  await page.getByTestId('tips-off').click();
  await expect(tip).toBeHidden();
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('globe-map-editor-tips')))!)).toMatchObject({ off: true, seen: ['snap', 'curve', 'style'] });
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  await skipGap(page);
  await page.getByTestId('tool-route').click();
  await page.evaluate(() => (window as any).__app.exports.offerTip());
  await expect(tip).toBeHidden();
  expect(await appState<boolean>(page, 'app.tips.element.hidden')).toBe(true);
});

test('el consejo tras exportar no sale si ya hay título o leyenda', async ({ page }) => {
  await openApp(page, { tips: true });
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.project.settings.legend.show = true;
    app.exports.offerTip();
  });
  await expect(page.getByTestId('tip')).toBeHidden();
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.project.settings.legend.show = false;
    app.exports.offerTip();
  });
  await expect(page.getByTestId('tip')).toHaveAttribute('data-tip', 'legend');
});
