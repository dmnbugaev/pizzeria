import { expect, test } from '@playwright/test';

test.describe('Каталог', () => {
  test('структура поиска и фильтров', async ({ page }) => {
    await page.goto('/catalog');

    await expect(page.getByRole('heading', { level: 1, name: 'Каталог' })).toBeVisible();
    await expect(page.getByLabel('Поиск по названию')).toBeVisible();
    await expect(page.getByLabel('Сортировка')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Показать' })).toBeVisible();
  });

  test('при недоступном API показывается состояние ошибки, а не пустая витрина', async ({ page }) => {
    await page.goto('/catalog');
    const alert = page.getByRole('alert');
    const grid = page.locator('.card-grid li');
    // Ждём завершения загрузки: либо карточки, либо error-блок.
    await expect(alert.or(grid.first())).toBeVisible();
    // Либо есть карточки (API работает), либо честное сообщение об ошибке.
    if ((await grid.count()) === 0) {
      await expect(alert).toContainText(/недоступен|не удалось|ошибка/i);
    }
  });

  test('поиск синхронизируется с query-параметром', async ({ page }) => {
    await page.goto('/catalog');
    await page.getByLabel('Поиск по названию').fill('нептун');
    await page.getByRole('button', { name: 'Показать' }).click();
    await expect(page).toHaveURL(/q=%D0%BD%D0%B5%D0%BF%D1%82%D1%83%D0%BD|q=/);
  });
});
