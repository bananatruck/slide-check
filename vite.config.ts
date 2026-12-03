import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { offline } from './scripts/vite-offline.ts'

export default defineConfig({
  base: '/slide-check/',
  plugins: [offline()],
  build: {
    target: 'es2023',
    // The pdf.js worker is one large file by design.
    chunkSizeWarningLimit: 1600,
    // Two pages: the landing page at the site's root, and the app at app/.
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        app: fileURLToPath(new URL('app/index.html', import.meta.url)),
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
