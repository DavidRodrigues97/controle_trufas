import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectManifest: { maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest}'] },
      manifest: {
        name: 'Controle de Trufas',
        short_name: 'Trufas',
        description: 'Controle financeiro das trufas: fiado, recebimentos, gastos e distribuição',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        background_color: '#fbf6f0',
        theme_color: '#5a3420',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Android: aparece "Trufas" na lista de compartilhar do app do banco
        share_target: {
          action: '/compartilhar',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { title: 'title', text: 'text', files: [{ name: 'arquivos', accept: ['image/*', 'application/pdf'] }] },
        },
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 1500 },
})
