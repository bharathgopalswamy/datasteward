/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // e2e/ holds Playwright tests, run separately with `npm run test:e2e`.
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
