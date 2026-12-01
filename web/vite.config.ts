import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Recipe Book',
        short_name: 'Recipes',
        display: 'standalone',
        start_url: '/',
        theme_color: '#faf8f5',
        background_color: '#faf8f5',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/v1\//],
        runtimeCaching: [],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    // Shared backend files in ../src import zod; resolve it from web/node_modules
    // (the Docker build has no root node_modules).
    alias: { '@shared': fileURLToPath(new URL('../src', import.meta.url)) },
    dedupe: ['zod'],
  },
  server: {
    // Loopback only: the dev proxy forwards /v1 to an API with no auth. Tailscale reaches it via
    // `tailscale serve`, so nothing else on the LAN can.
    host: '127.0.0.1',
    allowedHosts: ['.ts.net'],
    proxy: { '/v1': 'http://localhost:3000' },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
