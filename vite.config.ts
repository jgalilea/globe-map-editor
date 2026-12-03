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
// Google Fonts chosen for labels: kept in their own cache (it survives app updates) so the
// fonts also work offline after their first use.
const FONT_CACHE = 'gme-google-fonts';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method === 'GET' && FONT_HOSTS.includes(new URL(req.url).hostname)) {
    e.respondWith(
      caches.open(FONT_CACHE).then((c) =>
        c.match(req, { ignoreVary: true }).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok || res.type === 'opaque') c.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }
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

/**
 * Content-Security-Policy for the built page: everything comes from the app itself, the map
 * images are data:/blob: URLs and nothing is sent anywhere. The only exception is Google
 * Fonts, contacted only when a label uses one of its fonts. Not applied to the dev server
 * (Vite's hot reload needs websockets and inline scripts).
 */
function contentSecurityPolicy(standalone: boolean): Plugin {
  const policy = [
    "default-src 'self'",
    // The single-file build has its script inline.
    standalone ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    // Google Fonts, only when the user picks one of its fonts for a label.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' data: blob:",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  };
}

export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    // Relative base so the build works from any GitHub Pages sub-path.
    base: './',
    plugins: standalone
      ? [viteSingleFile(), standaloneHtml(), siteUrl(), contentSecurityPolicy(true)]
      : [offlineServiceWorker(), siteUrl(), contentSecurityPolicy(false)],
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
