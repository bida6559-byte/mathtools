import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Serves /admin and /scan (with or without a trailing slash or query) in dev and preview.
function cleanUrlPlugin() {
  const rewrite = (req, _res, next) => {
    const page = req.url?.match(/^\/(admin|scan)\/?(\?.*)?$/);
    if (page) req.url = `/${page[1]}/index.html${page[2] || ''}`;
    next();
  };
  return {
    name: 'clean-url',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [
    react(),
    cleanUrlPlugin(),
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
        // Admin console and gate scanner are online-only; don't make buyers download them.
        globIgnores: ['admin/**', 'scan/**', '**/admin-*.js', '**/scan-*.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/admin/, /^\/scan/],
        cleanupOutdatedCaches: true,
        // New deploys take over on the next page load, without interrupting this one.
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            // Admin-uploaded site images (banner, logo). URLs are versioned, so a
            // cached copy is always correct, and saved passes show the banner offline.
            urlPattern: /\/api\/media\/(hero|logo)\?v=/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'site-media',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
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
        scan: resolve(import.meta.dirname, 'scan/index.html'),
      },
    },
  },
});
