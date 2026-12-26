import { defineConfig } from '@playwright/test'
import path from 'node:path'

const rootDir = path.resolve(import.meta.dirname, '..')
const databaseUrl = process.env.BLITZDEUTSCH_E2E_DATABASE_URL
  ?? 'file:/tmp/opencode/blitzdeutsch-e2e.db'

// Keep the app server and the test worker pointed at the same isolated database.
process.env.DATABASE_URL = databaseUrl

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.visual.ts',
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR ?? '/tmp/opencode/blitzdeutsch-playwright',
  reporter: 'line',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    channel: 'chrome',
    headless: process.env.PLAYWRIGHT_HEADLESS !== 'false',
    launchOptions: { slowMo: process.env.PLAYWRIGHT_HEADLESS === 'false' ? 350 : 0 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:4173',
    cwd: rootDir,
    env: {
      DATABASE_URL: databaseUrl,
      PORT: '4173',
      HOST: '127.0.0.1',
      TRUST_PROXY: '0',
      TELEGRAM_COOKIE_SECURE: 'false',
    },
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
