import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: 'Sedge',
        short_name: 'Sedge',
        description: 'Handwritten notes, PDF annotation, audio-synced recording and AI, all offline-first.',
        theme_color: '#0d1117',
        background_color: '#0d1117',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // iOS caps PWA storage near 50 MB; keep only the app shell cached.
        //
        // `mjs` is not optional here. Vite emits pdf.js's 1.4 MB worker as
        // `pdf.worker.min-<hash>.mjs` and leaves a 68-byte `.js` stub holding
        // its URL. Listing only `js` cached the stub and not the engine, so the
        // app looked complete and then failed the moment anyone imported a PDF:
        // offline it could not fetch the worker at all, and online it asked the
        // previous deploy for a hash that deploy no longer serves. Either way
        // the import died with "Setting up fake worker failed".
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api/],
        // Without these a new deploy sits behind the old service worker until
        // every tab is closed — so you ship a fix, reload, and still see the
        // old app. Take control immediately instead.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Lets the page push a stuck update through. An older worker with no
        // skipWaiting keeps control until every client closes, which for an
        // installed home-screen app is effectively never — so the app asks.
        importScripts: ['sw-skip-waiting.js'],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 3001,
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: true },
    },
  },
  preview: { host: '0.0.0.0', port: 3001 },
  worker: { format: 'es' },
  optimizeDeps: { include: ['pdfjs-dist'] },
})
