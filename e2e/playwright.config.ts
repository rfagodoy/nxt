import { defineConfig, devices } from '@playwright/test'
import { join } from 'node:path'
import { URL_BASE } from './ambiente'

/* Ponta a ponta com navegador real (T-06, T-11). Roda contra um web + API já no ar
   (local ou no job `e2e` do CI) — ver e2e/README.md. Um worker só: os specs criam
   dados no mesmo banco de teste, e a ordem previsível facilita ler a falha. */
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  globalSetup: './preparo.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir: join(__dirname, 'resultados'),
  reporter: [['list'], ['html', { outputFolder: join(__dirname, 'relatorio'), open: 'never' }]],
  use: {
    baseURL: URL_BASE,
    storageState: join(__dirname, '.sessao', 'admin.json'),
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
