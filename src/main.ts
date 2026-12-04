import { getLang } from './i18n';
import { applyTheme } from './theme';
import { installColorPicker } from './color-picker';
import './style.css';
import { App } from './app';

declare const __STANDALONE__: boolean;

document.documentElement.lang = getLang();
applyTheme();
installColorPicker();
const app = new App(document.getElementById('app')!);
// Exposed for debugging and end-to-end tests (they wait for `app.isReady`).
(window as unknown as { __app: App }).__app = app;
// Bring back the work saved in this browser (or generate a planet if there is none).
void app.init();
// Save right away when the page is hidden or closed.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void app.autosave.saveNow();
});

// Offline support: the service worker precaches the whole app after the first visit.
if (import.meta.env.PROD && !__STANDALONE__ && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker no registrado:', err));
  });
}
