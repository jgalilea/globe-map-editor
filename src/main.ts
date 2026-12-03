import './style.css';
import { App } from './app';

declare const __STANDALONE__: boolean;

const app = new App(document.getElementById('app')!);
// Bring back the work saved in this browser, then expose the app (debugging and e2e tests).
app
  .restoreAutosave()
  .then((restored) => {
    if (restored) app.toast('Se ha recuperado tu último mapa.');
  })
  .finally(() => {
    (window as unknown as { __app: App }).__app = app;
  });
// Save right away when the page is hidden or closed.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void app.saveNow();
});

// Offline support: the service worker precaches the whole app after the first visit.
if (import.meta.env.PROD && !__STANDALONE__ && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker no registrado:', err));
  });
}
