// Generates the social preview image (Open Graph / Twitter) and the PNG app icons in public/.
// Uses the built app, so run `npm run build` first:  node scripts/generate-images.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4792, strictPort: true }, logLevel: 'silent' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

try {
  // 1. A decorated planet rendered by the app itself.
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 });
  await page.goto('http://localhost:4792/');
  await page.waitForFunction(() => window.__app?.isReady);
  const globePng = await page.evaluate(async () => {
    const app = window.__app;
    const e = app.editor;
    const label = (preset, u, v, text) => {
      e.labelPreset = preset;
      e.addLabelAt({ u, v }, text);
    };
    e.setTool('region');
    for (const [u, v] of [[0.5, 0.25], [0.6, 0.22], [0.64, 0.38], [0.56, 0.45], [0.49, 0.38]]) e.addPoint({ u, v });
    e.finishDrawing();
    Object.assign(e.selected, { name: 'Norvalia', fill: '#c9a227', fillOpacity: 0.25, stroke: '#ffd66b', strokeWidth: 4, labelSize: 40 });
    e.setTool('route');
    for (const [u, v] of [[0.57, 0.36], [0.5, 0.48], [0.42, 0.55], [0.36, 0.5]]) e.addPoint({ u, v });
    e.finishDrawing();
    Object.assign(e.selected, { width: 6, color: '#ff5a4f', showDuration: false });
    label('capital', 0.57, 0.36, 'Aldrecht');
    label('sea', 0.47, 0.62, 'Mar de Cristal');
    label('city', 0.36, 0.5, 'Puerto Niebla');
    e.select(null);
    app.commit();
    // Square, full-window globe view so the snapshot is not stretched.
    Object.assign(app.els.globeView.style, { position: 'fixed', left: '0', top: '0', width: '1000px', height: '1000px', zIndex: '10' });
    app.setView('globe');
    await new Promise((r) => setTimeout(r, 100));
    app.globe.resize();
    app.globe.applySettings({ stars: false, background: '#000000', tilt: 18 });
    app.globe.camera.position.set(0.45, 0.7, 3.6);
    app.globe.controls.update();
    app.globe.globe.spinGroup.rotation.y += 0.15;
    await new Promise((r) => setTimeout(r, 300));
    return app.globe.snapshot();
  });

  // 2. Share card, 1200×630.
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await card.setContent(`<!doctype html><html><head><style>
    body { margin:0; width:1200px; height:630px; overflow:hidden; font-family: Georgia, 'DejaVu Serif', serif;
      background: radial-gradient(circle at 75% 50%, #12305a 0%, #0a1222 45%, #05070d 100%); color:#e6ebf5; position:relative; }
    .stars { position:absolute; inset:0; background-image:
      radial-gradient(1px 1px at 10% 20%, #fff8, transparent), radial-gradient(1px 1px at 30% 80%, #fff6, transparent),
      radial-gradient(1.5px 1.5px at 45% 35%, #fff9, transparent), radial-gradient(1px 1px at 20% 60%, #fff5, transparent),
      radial-gradient(1px 1px at 52% 12%, #fff7, transparent), radial-gradient(1.5px 1.5px at 8% 88%, #fff8, transparent),
      radial-gradient(1px 1px at 38% 50%, #fff5, transparent), radial-gradient(1px 1px at 95% 8%, #fff7, transparent); }
    .globe { position:absolute; right:-40px; top:-15px; width:660px; height:660px; mix-blend-mode: screen; }
    .text { position:absolute; left:70px; top:0; bottom:0; width:520px; display:flex; flex-direction:column; justify-content:center; }
    h1 { font-size:76px; line-height:1; margin:0 0 22px; letter-spacing:1px; }
    p { font-family: system-ui, 'DejaVu Sans', sans-serif; font-size:29px; line-height:1.35; margin:0 0 30px; color:#b9c6de; }
    .tags { display:flex; flex-wrap:wrap; gap:10px; font-family: system-ui, 'DejaVu Sans', sans-serif; font-size:20px; }
    .tags span { border:1px solid #4aa3ff88; background:#4aa3ff22; border-radius:30px; padding:6px 16px; }
  </style></head><body><div class="stars"></div><img class="globe" src="${globePng}">
    <div class="text"><h1>Globe Map<br>Editor</h1>
    <p>Convierte tu mapa de fantasía o ciencia ficción en un planeta 3D.</p>
    <div class="tags"><span>Nombres</span><span>Rutas</span><span>Regiones</span><span>Escala</span><span>Capas</span><span>GIF</span><span>Offline</span></div></div>
  </body></html>`);
  await card.waitForLoadState('load');
  await card.screenshot({ path: 'public/og-image.png' });

  // 3. PNG icons (install prompts and iOS need raster icons).
  const svg = readFileSync('public/icon.svg', 'utf8');
  const icon = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
  for (const [size, name, maskable] of [[192, 'icon-192.png', false], [512, 'icon-512.png', false], [512, 'icon-maskable-512.png', true], [180, 'apple-touch-icon.png', true]]) {
    await icon.setViewportSize({ width: size, height: size });
    // Maskable icons keep the art inside the central 80 % safe zone on a full background.
    const inner = maskable ? Math.round(size * 0.8) : size;
    await icon.setContent(`<body style="margin:0;background:${maskable ? '#0f1420' : 'transparent'};display:grid;place-items:center;width:${size}px;height:${size}px">
      <img style="width:${inner}px;height:${inner}px" src="data:image/svg+xml,${encodeURIComponent(svg)}"></body>`);
    await icon.screenshot({ path: `public/${name}`, omitBackground: !maskable });
  }
  console.log('✓ public/og-image.png, iconos PNG');
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
