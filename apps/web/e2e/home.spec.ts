import { expect, test } from '@playwright/test';

test.describe('Главная страница', () => {
  test('заголовок, навигация и секции', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/Anime Pizza/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Пицца');

    const nav = page.getByRole('navigation', { name: 'Основная' });
    // На узком экране навигация свёрнута в popover — открываем его кнопкой «Меню».
    const catalogLink = nav.getByRole('link', { name: 'Каталог' });
    if (!(await catalogLink.isVisible())) {
      await nav.getByRole('button', { name: 'Меню' }).click();
    }
    await expect(catalogLink).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Популярное' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Акции' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Доставка и самовывоз' })).toBeVisible();
  });

  test('skip-link переводит фокус к содержимому', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Перейти к содержимому' });
    await expect(skipLink).toBeFocused();
    await skipLink.press('Enter');
    await expect(page.locator('#content')).toBeFocused();
  });

  test('CTA ведёт в каталог', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Выбрать пиццу' }).click();
    await expect(page).toHaveURL(/\/catalog/);
    await expect(page.getByRole('heading', { level: 1, name: 'Каталог' })).toBeVisible();
  });
});
