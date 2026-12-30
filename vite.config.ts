import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['keiologo.png'],
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        // シャトルバスGLB描画（three）統合後のマップchunkが2MB超のため上限を上げる。
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // GSIマップJSONは初回取得後にキャッシュし、データ版(?v=)更新で置換する。
        // 既定のprecacheには含めない（初回DL量を増やさない）。
        runtimeCaching: [
          {
            urlPattern: ({ url }: { url: URL }) => url.pathname.includes('/maps/') && url.pathname.endsWith('.json'),
            handler: 'CacheFirst' as const,
            options: {
              cacheName: 'gsi-maps',
              expiration: { maxEntries: 5, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // SoKanKanシャトルバスGLBは初回取得後にキャッシュする（precacheには含めない）。
            urlPattern: ({ url }: { url: URL }) => url.pathname.includes('/models/sfc-shuttle/'),
            handler: 'CacheFirst' as const,
            options: {
              cacheName: 'sokankan-glb',
              expiration: { maxEntries: 4, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Phase 25: local GSI-derived aerial/DEM assets and Blender GLB.
            urlPattern: ({ url }: { url: URL }) =>
              url.pathname.includes('/sfc-aerial/') || url.pathname.includes('/sfc-3d/'),
            handler: 'CacheFirst' as const,
            options: {
              cacheName: 'sfc-phase25-assets',
              expiration: { maxEntries: 16, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
      manifest: {
        name: '参考書スケジュール管理',
        short_name: 'スケジュール管理',
        description: '参考書の進捗を記録して今日の目標を自動計算',
        lang: 'ja',
        start_url: '.',
        display: 'standalone',
        background_color: '#f2f4f8',
        theme_color: '#f2f4f8',
        icons: [
          { src: 'icons/icon-192-v2.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512-v2.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./test/setup.ts'],
    testTimeout: 15000,
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.opencode/**',
      '**/.superpowers/**',
      '**/.worktrees/**',
      '**/worktrees/**',
      // 別リポジトリのsubmodule配下は外側suiteの対象外（内側で個別に実行）
      'src/スケジュール管理アプリ/**',
    ],
  },
})