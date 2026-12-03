import { defineConfig, type Plugin } from 'vitest/config';
import { readFileSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Emits a service worker that precaches every file of the build, so the app keeps working
 * offline after the first visit (and can be installed as an app).
 */
/** Public URL of the deployed site, used for absolute links in share previews. */
const SITE_URL = (process.env.SITE_URL ?? 'https://jgalilea.github.io/globe-map-editor/').replace(/\/?$/, '/');

function siteUrl(): Plugin {
  return { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL) };
}

function offlineServiceWorker(): Plugin {
  return {
    name: 'offline-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const version = Date.now().toString(36);
      const precache = ['./', ...files.map((f) => `./${f}`), './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];
      const sw = `// Generado en el build. Precarga toda la app para uso sin conexión.
const CACHE = 'globe-map-editor-${version}';
const PRECACHE = ${JSON.stringify([...new Set(precache)])};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('globe-map-editor-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => (req.mode === 'navigate' ? caches.match('./', { ignoreVary: true }) : Response.error()));
    }),
  );
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
    },
  };
}

/** Standalone build: inline the icon and drop the manifest so the file needs nothing else. */
function standaloneHtml(): Plugin {
  return {
    name: 'standalone-html',
    transformIndexHtml(html) {
      const icon = readFileSync('public/icon.svg', 'utf8');
      return html
        .replace(/<link rel="manifest"[^>]*>\s*/, '')
        .replace(/<link rel="apple-touch-icon"[^>]*>\s*/, '')
        .replace('href="./icon.svg"', `href="data:image/svg+xml,${encodeURIComponent(icon)}"`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    // Relative base so the build works from any GitHub Pages sub-path.
    base: './',
    plugins: standalone ? [viteSingleFile(), standaloneHtml(), siteUrl()] : [offlineServiceWorker(), siteUrl()],
    // The standalone build is a single HTML file that also works opened from disk (file://).
    publicDir: standalone ? false : 'public',
    build: standalone
      ? { outDir: 'dist-standalone', emptyOutDir: true, chunkSizeWarningLimit: 2000 }
      : { outDir: 'dist', chunkSizeWarningLimit: 1200 },
    define: { __STANDALONE__: JSON.stringify(standalone) },
    test: {
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  };
});
