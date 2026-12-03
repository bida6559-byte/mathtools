import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function adminCleanUrlPlugin() {
  return {
    name: 'admin-clean-url',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/admin' || req.url === '/admin/') {
          req.url = '/admin/index.html';
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/admin' || req.url === '/admin/') {
          req.url = '/admin/index.html';
        }
        next();
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [
    react(),
    adminCleanUrlPlugin(),
    // Service worker: precaches the ticket site (HTML, JS, CSS, logo, images) on
    // first visit, so repeat visits load from the device and the site opens
    // offline (buyers can show saved passes at the gate without signal).
    // API calls go to another origin and are never cached here; live data is
    // handled by the IndexedDB sync engine (src/lib/syncEngine.js).
    VitePWA({
      registerType: 'prompt', // never force-reload a buyer mid-checkout
      injectRegister: false, // registered in src/main.jsx
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,jpg,png,webp,woff2}'],
        // The admin console is online-only; don't make buyers download it.
        globIgnores: ['admin/**', '**/admin-*.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/admin/],
        cleanupOutdatedCaches: true,
        // New deploys take over on the next page load, without interrupting this one.
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css' },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-files',
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin/index.html'),
      },
    },
  },
});
