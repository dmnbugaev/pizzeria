import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, watchPage } from './support/helpers';

/**
 * Математическая модель: серверный расчёт, 8 ECharts-графиков
 * и отсутствие горизонтального overflow на 375/768/1280.
 */
test.describe('Математическая модель', () => {
  test('расчёт рендерит 8 графиков без горизонтального скролла', async ({ page }) => {
    const guard = watchPage(page);

    await page.goto('/math-model');
    await expect(page.getByRole('heading', { level: 1, name: 'Математическая модель' })).toBeVisible();

    await page.getByRole('button', { name: 'Рассчитать' }).click();

    const result = page.getByRole('region', { name: /Результат/ });
    await expect(result).toBeVisible();
    await expect(result.getByText('Итого')).toBeVisible();

    // Все 8 графиков из ответа API отрисованы ECharts (canvas внутри контейнера).
    const charts = page.locator('.math-chart');
    await expect(charts).toHaveCount(8);
    await expect(page.locator('.math-chart__canvas canvas').first()).toBeVisible();
    await expect(page.locator('.math-chart__canvas canvas')).toHaveCount(8);

    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(charts.first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }

    guard.assertClean();
  });
});
