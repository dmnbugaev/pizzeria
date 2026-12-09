import { defineConfig, devices } from '@playwright/test';

/**
 * E2E-спеки требуют запущенные приложения:
 *   web:  pnpm --filter @anime-pizza/web dev   (http://localhost:3000)
 *   api:  pnpm --filter @anime-pizza/api dev   (http://localhost:3001)
 * Подмены бизнес-ответов нет: при недоступном API проверяются error-состояния.
 *
 * Стабильность: последовательный прогон (общее демо-состояние БД),
 * один повтор flaky-проверки, trace на первом retry.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 1,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    locale: 'ru-RU',
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
