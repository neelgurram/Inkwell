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
        name: 'Inkwell',
        short_name: 'Inkwell',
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
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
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
