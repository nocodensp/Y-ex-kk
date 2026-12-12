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
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        importScripts: ['/push-sw.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
    }),
  ],
});
