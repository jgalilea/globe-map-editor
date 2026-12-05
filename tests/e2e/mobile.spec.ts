import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { appState } from './helpers';

/** A device's screen, density and touch, in the Chromium these tests run on. */
function device(name: string) {
  const { defaultBrowserType: _browser, ...rest } = devices[name];
  return { ...rest, locale: 'es-ES' };
}

const phone = device('Pixel 7');

async function openOn(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__app?.isReady);
}

/** Screen point of a map position in the flat view. */
async function at(page: Page, u: number, v: number): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('flat-view').boundingBox())!;
  const f = await page.evaluate(() => {
    const fl = (window as any).__app.flat;
    return { ox: fl.ox, oy: fl.oy, w: fl.mapW, shift: fl.lonShift };
  });
  return { x: box.x + f.ox + (u - f.shift) * f.w, y: box.y + f.oy + (v * f.w) / 2 };
}

type Pt = { x: number; y: number };
const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Pt[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })) });

test.describe('móvil', () => {
  test.use(phone);

  test('la página cabe en la pantalla y los paneles se abren como cajones', async ({ page }) => {
    await openOn(page);
    // Nothing sticks out sideways: the top bar scrolls on its own.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const vp = (await page.getByTestId('viewport').boundingBox())!;
    expect(vp.width).toBeGreaterThan(380);
    expect(vp.height).toBeGreaterThan(500);
    // Panels start closed (off screen) and open from their buttons.
    await expect(page.getByTestId('layers')).not.toBeInViewport();
    await page.getByTestId('open-layers').tap();
    await expect(page.getByTestId('layers')).toBeInViewport();
    // (A moment later: the tap that opened it must not close it straight away.)
    await page.waitForTimeout(500);
    await page.getByTestId('drawer-backdrop').tap({ position: { x: 380, y: 400 } });
    await expect(page.getByTestId('layers')).not.toBeInViewport();
    await page.getByTestId('open-props').tap();
    await expect(page.getByTestId('props')).toBeInViewport();
    await page.getByTestId('close-right').tap();
    await expect(page.getByTestId('props')).not.toBeInViewport();
    // In portrait the flat map fills the height (wider than the screen; drag to see the rest).
    expect(await appState<number>(page, 'app.flat.mapW')).toBeGreaterThan(vp.width);
  });

  test('dibuja una ruta con toques y la termina con el botón', async ({ page }) => {
    await openOn(page);
    await expect(page.getByTestId('hint')).toContainText('Toca');
    await page.getByTestId('tool-route').tap();
    await expect(page.getByTestId('draw-actions')).toBeHidden();
    for (const [u, v] of [[0.45, 0.45], [0.5, 0.5], [0.55, 0.45]]) {
      const p = await at(page, u, v);
      await page.touchscreen.tap(p.x, p.y);
    }
    await expect(page.getByTestId('draw-actions')).toBeVisible();
    await page.getByTestId('draw-undo').tap();
    expect(await appState<number>(page, 'app.editor.drawingCount')).toBe(2);
    await page.getByTestId('draw-finish').tap();
    expect(await appState<number>(page, 'app.project.layers[2].items[0].points.length')).toBe(2);
    await expect(page.getByTestId('draw-actions')).toBeHidden();
  });

  test('un nombre nuevo abre el panel de propiedades para escribirlo', async ({ page }) => {
    await openOn(page);
    await page.getByTestId('tool-label').tap();
    const p = await at(page, 0.5, 0.5);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.getByTestId('label-text')).toBeInViewport();
  });

  test('la ayuda explica los gestos táctiles en vez de los atajos de teclado', async ({ page }) => {
    await openOn(page);
    await page.getByTestId('help').tap();
    const help = page.getByTestId('help-dialog');
    await expect(help).toBeInViewport();
    await expect(help).toContainText('Pellizcar');
    await expect(help).toContainText('Dos dedos');
    await expect(help).toContainText('Seleccionar varios');
    await expect(help).not.toContainText('Ctrl+Z');
    await expect(help).not.toContainText('Flechas');
  });

  test('pellizcar hace zoom en el mapa plano', async ({ page }) => {
    await openOn(page);
    const cdp = await page.context().newCDPSession(page);
    const box = (await page.getByTestId('flat-view').boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const before = await appState<number>(page, 'app.flat.mapW');
    await touch(cdp, 'touchStart', [{ x: cx - 40, y: cy }, { x: cx + 40, y: cy }]);
    for (let i = 1; i <= 5; i++) await touch(cdp, 'touchMove', [{ x: cx - 40 - i * 16, y: cy }, { x: cx + 40 + i * 16, y: cy }]);
    await touch(cdp, 'touchEnd', []);
    const after = await appState<number>(page, 'app.flat.mapW');
    expect(after / before).toBeGreaterThan(1.8);
    // The pinch did not add anything to the map.
    expect(await appState<number>(page, 'app.project.layers.reduce((n, l) => n + l.items.length, 0)')).toBe(0);
  });

  test('mantener pulsado un punto lo borra', async ({ page }) => {
    await openOn(page);
    await page.evaluate(() => {
      const app = (window as any).__app;
      app.editor.setTool('route');
      for (const p of [{ u: 0.45, v: 0.5 }, { u: 0.5, v: 0.45 }, { u: 0.55, v: 0.5 }]) app.editor.addPoint(p);
      app.editor.finishDrawing();
    });
    const cdp = await page.context().newCDPSession(page);
    // A tap first, so the editor knows a finger is used (bigger handles).
    const empty = await at(page, 0.2, 0.8);
    await page.touchscreen.tap(empty.x, empty.y);
    await page.evaluate(() => (window as any).__app.editor.select((window as any).__app.project.layers[2].items[0].id));
    const p = await at(page, 0.5, 0.45);
    await touch(cdp, 'touchStart', [p]);
    await page.waitForTimeout(900);
    await touch(cdp, 'touchEnd', []);
    expect(await appState<number>(page, 'app.project.layers[2].items[0].points.length')).toBe(2);
  });

  test('en vertical el globo cabe entero a lo ancho', async ({ page }) => {
    await openOn(page);
    await page.getByTestId('view-globe').click();
    const fit = () =>
      page.evaluate(() => {
        const g = (window as any).__app.globe;
        const cam = g.camera;
        const half = ((cam.fov / 2) * Math.PI) / 180;
        const across = Math.atan(Math.tan(half) * cam.aspect);
        // How many globe radii fit from the centre to each side of the view.
        return { aspect: cam.aspect, fov: cam.fov, radii: Math.sin(across) * cam.position.distanceTo(g.controls.target) };
      });
    const tall = await fit();
    expect(tall.aspect).toBeLessThan(1);
    expect(tall.fov).toBeGreaterThan(35);
    expect(tall.radii).toBeGreaterThan(1.05);
    // On its side the phone is wide: the usual 35°.
    await page.setViewportSize({ width: 915, height: 412 });
    await expect.poll(async () => (await fit()).fov).toBe(35);
  });

  test('el globo dibuja menos píxeles y gira con un dedo', async ({ page }) => {
    await openOn(page);
    await page.getByTestId('view-globe').click();
    await expect(page.getByTestId('globe-canvas')).toBeVisible();
    // A 2.6× screen: the globe draws at 1.5× and its overlay at 2×, so the spin stays smooth.
    const sizes = await page.evaluate(() => {
      const g = (window as any).__app.globe;
      return { ratio: g.renderer.getPixelRatio(), css: g.element.clientWidth, overlay: g.overlayCanvas.width };
    });
    expect(sizes.ratio).toBe(1.5);
    expect(sizes.overlay).toBe(Math.round(sizes.css * 2));
    // No blur behind the buttons over the map: it would be redone on every frame.
    await expect(page.locator('.view-switch')).toHaveCSS('backdrop-filter', 'none');
    // One finger turns the planet (the camera moves round it) and adds nothing to the map.
    const box = (await page.getByTestId('globe-view').boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const before = await appState<number>(page, 'app.globe.camera.position.x');
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, 'touchStart', [{ x: cx - 60, y: cy }]);
    for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', [{ x: cx - 60 + i * 20, y: cy }]);
    await touch(cdp, 'touchEnd', []);
    await expect.poll(() => appState<number>(page, 'app.globe.camera.position.x')).toBeLessThan(before - 0.2);
    expect(await appState<number>(page, 'app.project.layers.reduce((n, l) => n + l.items.length, 0)')).toBe(0);
  });
});

test.describe('tablet', () => {
  test.use(device('iPad (gen 7) landscape'));

  test('en horizontal se ven los dos paneles y nada se corta', async ({ page }) => {
    await openOn(page);
    await expect(page.getByTestId('layers')).toBeInViewport();
    await expect(page.getByTestId('props')).toBeInViewport();
    await expect(page.getByTestId('open-layers')).toBeHidden();
    const fits = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid=layer]')].every((l) => {
        const del = l.querySelector('[data-testid=layer-delete]')!.getBoundingClientRect();
        return del.right <= l.getBoundingClientRect().right;
      }),
    );
    expect(fits).toBe(true);
    // Without a mouse, only the active layer shows its buttons, and no layer name is cut.
    await expect(page.locator('[data-testid=layer].active [data-testid=layer-delete]')).toBeVisible();
    await expect(page.locator('[data-testid=layer]:not(.active) [data-testid=layer-delete]')).toHaveCount(3);
    await expect(page.locator('[data-testid=layer]:not(.active) [data-testid=layer-delete]').first()).toBeHidden();
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLInputElement>('[data-testid=layer-name]')].filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.value),
    );
    expect(cut).toEqual([]);
    // The hint does not cover the view buttons.
    const hint = (await page.getByTestId('hint').boundingBox())!;
    const buttons = (await page.getByTestId('fit-view').boundingBox())!;
    expect(hint.y).toBeGreaterThan(buttons.y + buttons.height);
  });
});

test.describe('tablet en horizontal, con el dedo', () => {
  test.use(device('iPad (gen 7) landscape'));

  test('los controles tienen tamaño de dedo aunque la pantalla sea ancha', async ({ page }) => {
    await openOn(page);
    for (const id of ['tool-select', 'tool-route', 'undo', 'help', 'fit-view', 'layer-lock']) {
      const box = (await page.getByTestId(id).first().boundingBox())!;
      expect(Math.min(box.width, box.height), id).toBeGreaterThanOrEqual(36);
    }
    // The active layer's buttons go to their own line rather than squeeze its name.
    const name = (await page.locator('[data-testid=layer].active [data-testid=layer-name]').boundingBox())!;
    expect(name.width).toBeGreaterThan(90);
    // The opacity row stays inside its card.
    const inside = await page.evaluate(() => {
      const card = document.querySelector('[data-testid=layer].active')!.getBoundingClientRect();
      const lock = document.querySelector('[data-testid=layer].active [data-testid=layer-lock]')!.getBoundingClientRect();
      return lock.right <= card.right;
    });
    expect(inside).toBe(true);
  });
});

test.describe('móvil pequeño (320 px)', () => {
  test.use(device('iPhone SE'));

  /** Visible controls that stick out of the screen sideways. */
  const outside = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, input, select')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && !el.closest('aside:not(.open)') && (r.left < 0 || r.right > innerWidth);
        })
        .map((el) => el.dataset.testid ?? el.tagName),
    );

  test('todo cabe en la pantalla: barra superior, herramientas, dibujo y propiedades', async ({ page }) => {
    await openOn(page);
    expect(await outside(page)).toEqual([]);
    await expect(page.getByTestId('help')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('redo')).toBeInViewport({ ratio: 1 });
    // Drawing a route: Finish, last point and cancel fit too.
    await page.evaluate(() => {
      const e = (window as any).__app.editor;
      e.setTool('route');
      e.addPoint({ u: 0.2, v: 0.5 });
    });
    await expect(page.getByTestId('draw-actions')).toBeVisible();
    expect(await outside(page)).toEqual([]);
    // In the narrow properties drawer, each setting's name goes above its control.
    await page.evaluate(() => {
      const a = (window as any).__app;
      a.editor.cancelDrawing();
      a.editor.setTool('select');
      a.editor.addLabelAt({ u: 0.3, v: 0.4 }, 'Aldmere');
      a.shell.openDrawer('right');
    });
    // The drawer slides in: measure once it is there.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x instanceof CSSTransition).map((x) => x.finished)));
    const text = page.getByTestId('label-text');
    await expect(text).toBeInViewport();
    const label = (await page.locator(`label[for="${await text.getAttribute('id')}"]`).boundingBox())!;
    const input = (await text.boundingBox())!;
    expect(label.y + label.height).toBeLessThanOrEqual(input.y + 1);
    expect(await outside(page)).toEqual([]);
  });
});

test('en escritorio no hay cajones ni botones táctiles', async ({ page }) => {
  await openOn(page);
  await expect(page.getByTestId('open-layers')).toBeHidden();
  await expect(page.getByTestId('layers')).toBeInViewport();
  await expect(page.getByTestId('hint')).toContainText('Clic');
});

test('la ayuda muestra los atajos y las licencias de terceros', async ({ page }) => {
  await openOn(page);
  await page.getByTestId('help').click();
  const help = page.getByTestId('help-dialog');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Ctrl+Z');
  await expect(help).toContainText('Flechas');
  await expect(help).toContainText('doble clic');
  await expect(help).toContainText('Arrastrar un punto ◦');
  await expect(help).not.toContainText('Pellizcar');
  await expect(help).not.toContainText('Dos dedos');
  await page.getByTestId('third-party-licenses').locator('summary').click();
  const text = await page.getByTestId('third-party-licenses').locator('pre').textContent();
  for (const notice of ['three.js authors', 'Matt DesLauriers', 'Paweł Kuna', 'Permission is hereby granted']) expect(text).toContain(notice);
  // Esc closes it.
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
});
