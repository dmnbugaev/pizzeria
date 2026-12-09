import { expect, test } from '@playwright/test';
import { loginViaUi, watchPage, USERS } from './support/helpers';

/**
 * Форма входа: успешный логин и ошибка при неверном пароле.
 * Неверный пароль — ожидаемый negative-ответ 401 от /auth/login.
 */
test.describe('Вход', () => {
  test('неверный пароль показывает ошибку, форма остаётся доступной', async ({ page }) => {
    const guard = watchPage(page);
    guard.allow(/\/api\/auth\/login/, [401]);

    await page.goto('/login');
    await page.getByLabel('Эл. почта').fill(USERS.customer);
    await page.getByLabel('Пароль', { exact: true }).fill('definitely-wrong-password');
    await page.getByRole('button', { name: 'Войти' }).click();

    await expect(page.getByRole('alert')).toBeVisible();
    // Остаёмся на странице входа — можно исправить ввод.
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'Войти' })).toBeEnabled();

    guard.assertClean();
  });

  test('успешный вход ведёт в личный кабинет', async ({ page }) => {
    const guard = watchPage(page);

    await loginViaUi(page, USERS.customer);
    await expect(page.getByRole('heading', { name: 'Мои заказы' })).toBeVisible();

    guard.assertClean();
  });
});
