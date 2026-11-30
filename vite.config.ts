import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';

// Served from https://<user>.github.io/training/
const base = '/training/';

export default defineConfig({
  base,
  // Which build a phone is running, shown in Settings. GitHub Actions sets the variable.
  define: { __BUILD__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) || 'dev') },
  plugins: [
    svelte(),
    VitePWA({
      // Not autoUpdate: that reloads the page as soon as a new version lands, even mid-workout.
      // src/main.ts picks the moment.
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Training',
        short_name: 'Training',
        description: 'Log gym workouts, follow your progress and plan the next session. Works offline.',
        lang: 'en',
        id: base,
        start_url: base,
        scope: base,
        display: 'standalone',
        display_override: ['standalone'],
        prefer_related_applications: false,
        orientation: 'portrait',
        background_color: '#0d1017',
        theme_color: '#0d1017',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,webmanifest,woff2}'],
        navigateFallback: `${base}index.html`,
        // The barcode scanner's .wasm (about 1 MB) isn't precached: it's fetched from the app itself the
        // first time the scanner opens, then kept, so scanning works offline from then on. Its name
        // carries a hash, so a new version is a new entry and the old one is let go. Nothing from Open
        // Food Facts is cached here: a food the user picks is saved on the device instead.
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.endsWith('.wasm'),
            handler: 'CacheFirst',
            options: { cacheName: 'scanner-wasm', expiration: { maxEntries: 2 } },
          },
        ],
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
