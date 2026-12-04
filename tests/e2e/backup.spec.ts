import { expect, test } from '@playwright/test';
import { appState, openApp } from './helpers';

/** Makes `n` changes, each one a step in the history (adding a name records it by itself). */
const edits = (page: import('@playwright/test').Page, n: number) =>
  page.evaluate((n) => {
    const app = (window as any).__app;
    for (let i = 0; i < n; i++) app.editor.addLabelAt({ u: 0.1 + (i % 40) * 0.02, v: 0.2 + Math.floor(i / 40) * 0.05 }, `N${i}`);
  }, n);

test('el trabajo está solo en el navegador: se avisa una vez, se pide conservarlo y se recuerda descargar una copia', async ({ page }) => {
  // Records the request to keep the data (browsers answer it by themselves or ask the user).
  await page.addInitScript(() => {
    (window as any).__persistAsked = 0;
    const storage = navigator.storage as any;
    storage.persisted = async () => false;
    storage.persist = async () => {
      (window as any).__persistAsked++;
      return true;
    };
  });
  await openApp(page, { storageNotice: true });
  const tip = page.getByTestId('tip');
  // Nothing on arrival: only once there is work.
  await expect(tip).toBeHidden();
  expect(await page.evaluate(() => (window as any).__persistAsked)).toBe(0);
  await edits(page, 1);
  await expect(tip).toBeVisible();
  await expect(tip).toHaveAttribute('data-tip', 'storage');
  await expect(tip).toContainText('solo en este navegador');
  expect(await page.evaluate(() => (window as any).__persistAsked)).toBe(1);
  // It stays (it is not a tip that goes away), until closed.
  await page.waitForTimeout(500);
  await expect(tip).toBeVisible();
  await page.getByTestId('tip-close').click();
  await expect(tip).toBeHidden();
  // Asked once per visit.
  await edits(page, 3);
  expect(await page.evaluate(() => (window as any).__persistAsked)).toBe(1);
  await expect(tip).toBeHidden();

  // 50 changes without a copy: a reminder, whose button downloads the project.
  await edits(page, 45);
  await expect(tip).toBeHidden();
  await edits(page, 1);
  await expect(tip).toHaveAttribute('data-tip', 'backup');
  await expect(tip).toContainText('50 cambios');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('notice-action').click()]);
  expect(dl.suggestedFilename()).toMatch(/\.globe\.json$/);
  await expect(tip).toBeHidden();
  expect(await appState<number>(page, 'app.backup.state.changes')).toBe(0);

  // The count is kept with the work; the notice is not shown again in this browser.
  await edits(page, 5);
  await page.evaluate(() => (window as any).__app.autosave.saveNow());
  await page.reload();
  await page.waitForFunction(() => (window as any).__app?.isReady);
  expect(await appState<number>(page, 'app.backup.state.changes')).toBe(5);
  await edits(page, 1);
  await expect(page.getByTestId('tip')).toBeHidden();
});

test('la ayuda explica dónde se guarda el trabajo', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('help').click();
  await expect(page.getByTestId('help-storage')).toContainText('solo en este navegador');
  await expect(page.getByTestId('help-storage')).toContainText('Guardar proyecto');
});
