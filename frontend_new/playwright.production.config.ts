import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e', testMatch: 'cap125-production.spec.ts', timeout: 60_000, workers: 1,
  outputDir: './node_modules/.cache/cap125-production-results',
  use: { baseURL: 'http://127.0.0.1:4173', headless: true, viewport: { width: 1280, height: 800 } },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --outDir node_modules/.cache/cap125-production',
    port: 4173, reuseExistingServer: true, timeout: 30_000,
  },
});
