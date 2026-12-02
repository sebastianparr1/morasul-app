import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate', // el service worker nuevo se activa solo (skipWaiting + clientsClaim)
      injectRegister: false, // lo registra src/components/AvisoActualizacion.tsx, que además avisa "Hay una versión nueva"
      includeAssets: ['logo.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Morasul Cream',
        short_name: 'Morasul',
        description: 'Gestión de helados Morasul Cream',
        lang: 'es',
        theme_color: '#4A388E',
        background_color: '#E8ECF2',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        id: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { navigateFallback: '/index.html', globPatterns: ['**/*.{js,css,html,png,svg}'], cleanupOutdatedCaches: true, skipWaiting: true, clientsClaim: true },
    }),
  ],
})
