import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// In dev mode, clean up any stale dev service worker left from earlier builds
// (without touching IndexedDB or user data). Production builds register the full offline SW.
if (import.meta.env.DEV) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) {
          registration.unregister().catch(() => {});
        }
      })
      .catch(() => {});
  }
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => {
        for (const key of keys) {
          if (key.startsWith('workbox-precache')) {
            caches.delete(key).catch(() => {});
          }
        }
      })
      .catch(() => {});
  }
} else {
  // Register offline service worker (silently skips if blocked in restricted sandboxes)
  try {
    registerSW({ immediate: true });
  } catch {
    // Service worker unavailable in current context
  }
}

createRoot(document.getElementById('root')!).render(<App />);
