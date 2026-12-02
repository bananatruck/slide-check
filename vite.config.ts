import { defineConfig } from 'vitest/config'
import { offline } from './scripts/vite-offline.ts'

export default defineConfig({
  base: '/slide-check/',
  plugins: [offline()],
  build: {
    target: 'es2023',
    // The pdf.js worker is one large file by design.
    chunkSizeWarningLimit: 1600,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
