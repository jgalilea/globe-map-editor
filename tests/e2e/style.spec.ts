import { expect, test } from '@playwright/test';
import { appState, openApp } from './helpers';

test('copiar estilo de una región y pegarlo en otras dos (botones y Ctrl+Alt)', async ({ page }) => {
  await openApp(page);
  const ids = await page.evaluate(() => {
    const app = (window as any).__app;
    const e = app.editor;
    const make = (u: number) => {
      e.setTool('region');
      for (const q of [[u, 0.3], [u + 0.08, 0.3], [u + 0.08, 0.4]]) e.addPoint({ u: q[0], v: q[1] });
      return e.finishDrawing();
    };
    const a = make(0.1);
    a.fill = '#7b5cd6';
    a.strokeWidth = 5;
    a.dash = 'dotted';
    const b = make(0.3);
    const c = make(0.5);
    e.setTool('select');
    e.select(a.id);
    app.commit();
    app.props.refresh();
    return [a.id, b.id, c.id];
  });
  await expect(page.getByTestId('paste-style')).toHaveCount(0);
  await page.getByTestId('copy-style').click();
  // Pasting onto the other two at once.
  await page.evaluate(([b, c]) => (window as any).__app.editor.selectMany([b, c]), [ids[1], ids[2]]);
  await page.getByTestId('paste-style').click();
  const regions = () => appState<any[]>(page, "app.project.layers.flatMap((l) => l.items).filter((i) => i.kind === 'region').map((i) => [i.name, i.fill, i.strokeWidth, i.dash])");
  const after = await regions();
  expect(after.map((r) => r.slice(1))).toEqual([['#7b5cd6', 5, 'dotted'], ['#7b5cd6', 5, 'dotted'], ['#7b5cd6', 5, 'dotted']]);
  // Names are their own.
  expect(new Set(after.map((r) => r[0])).size).toBe(3);
  // One undo takes back the whole paste.
  await page.keyboard.press('Control+z');
  expect((await regions()).map((r) => r[1]).filter((f) => f === '#7b5cd6')).toHaveLength(1);

  // Keyboard, with a label: Ctrl+Alt+C on one, Ctrl+Alt+V on another.
  await page.evaluate(() => {
    const app = (window as any).__app;
    const e = app.editor;
    e.labelPreset = 'city';
    const x = e.addLabelAt({ u: 0.2, v: 0.6 }, 'Uno');
    x.color = '#d94841';
    x.bold = true;
    const y = e.addLabelAt({ u: 0.4, v: 0.6 }, 'Dos');
    app.commit();
    e.select(x.id);
    (window as any).__y = y.id;
  });
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press('Control+Alt+KeyC');
  await page.evaluate(() => (window as any).__app.editor.select((window as any).__y));
  await page.keyboard.press('Control+Alt+KeyV');
  const dos = await appState<any>(page, "app.project.layers.flatMap((l) => l.items).find((i) => i.text === 'Dos')");
  expect(dos).toMatchObject({ color: '#d94841', bold: true, text: 'Dos' });
  // A label's style does not go onto a region.
  await page.evaluate((id) => (window as any).__app.editor.select(id), ids[1]);
  await expect(page.getByTestId('paste-style')).toHaveCount(0);
});
