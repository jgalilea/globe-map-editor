import './style.css';
import { App } from './app';

declare const __STANDALONE__: boolean;

const app = new App(document.getElementById('app')!);
// Exposed for debugging and end-to-end tests.
(window as unknown as { __app: App }).__app = app;

// Offline support: the service worker precaches the whole app after the first visit.
if (import.meta.env.PROD && !__STANDALONE__ && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker no registrado:', err));
  });
}
