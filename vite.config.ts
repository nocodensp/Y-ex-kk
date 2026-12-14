import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // le dossier est synchronisé par OneDrive : la surveillance par scrutation évite les rechargements manqués
  server: { watch: { usePolling: true, interval: 300 } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: { enabled: true },
      includeAssets: ['favicon.svg', 'logo-blanc.svg', 'logo.svg'],
      manifest: {
        name: 'Yéex Ñàkk',
        short_name: 'Yéex Ñàkk',
        description: 'Ventes flash à Dakar. Commande en 30 secondes, paiement à la livraison.',
        lang: 'fr',
        start_url: '/',
        display: 'standalone',
        background_color: '#2A0545',
        theme_color: '#4A0B73',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/badge-panier-96.png', sizes: '96x96', type: 'image/png', purpose: 'monochrome' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        importScripts: ['/push-sw.js'],
        // tout l'application est installée sur l'appareil dès la première visite (fonctionne hors ligne),
        // sauf le module Excel (réservé à l'administration), chargé seulement quand on s'en sert
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,woff2,webmanifest}'],
        globIgnores: ['**/xlsx-*.js', '**/productExcel-*.js', 'og-boutique.jpg'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: { cacheName: 'yeex-assets-v1', expiration: { maxEntries: 30, maxAgeSeconds: 31536000 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'yeex-fonts-css-v1', expiration: { maxEntries: 4, maxAgeSeconds: 31536000 } },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            handler: 'CacheFirst',
            options: { cacheName: 'yeex-fonts-v1', expiration: { maxEntries: 30, maxAgeSeconds: 31536000 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/[a-z0-9]+\.supabase\.co\/rest\/v1\/banners(?:\?|&).*active=eq\.true(?:&|$)/,
            handler: 'NetworkFirst',
            options: { networkTimeoutSeconds: 4, cacheName: 'yeex-public-banners-v1', expiration: { maxEntries: 5, maxAgeSeconds: 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/[a-z0-9]+\.supabase\.co\/rest\/v1\/products(?:\?|&).*active=eq\.true(?:&|$)/,
            handler: 'NetworkFirst',
            options: { networkTimeoutSeconds: 4, cacheName: 'yeex-public-products-v1', expiration: { maxEntries: 60, maxAgeSeconds: 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/[a-z0-9]+\.supabase\.co\/rest\/v1\/zones(?:\?|&).*active=eq\.true(?:&|$)/,
            handler: 'NetworkFirst',
            options: { networkTimeoutSeconds: 4, cacheName: 'yeex-public-zones-v1', expiration: { maxEntries: 10, maxAgeSeconds: 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/[a-z0-9]+\.supabase\.co\/rest\/v1\/settings(?:\?|&).*id=eq\.1(?:&|$)/,
            handler: 'NetworkFirst',
            options: { networkTimeoutSeconds: 4, cacheName: 'yeex-public-settings-v1', expiration: { maxEntries: 3, maxAgeSeconds: 86400 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/produits\//,
            handler: 'CacheFirst',
            options: { cacheName: 'yeex-product-images-v1', expiration: { maxEntries: 400, maxAgeSeconds: 2592000, purgeOnQuotaError: true }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
});
