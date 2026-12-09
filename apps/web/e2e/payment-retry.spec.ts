import { expect } from '@playwright/test';
import {
  addConfiguredProductToCart,
  configureProduct,
  openFirstPizzaFromCatalog,
  roleTest,
  watchPage,
} from './support/helpers';

const test = roleTest('customer');

/**
 * Онлайн-оплата: демонстрационный сбой и повторная оплата со страницы заказа.
 * Ответ «сбой оплаты» может прийти как 4xx — это ожидаемый negative-ответ.
 */
test.describe('Онлайн-оплата: сбой и повтор', () => {
  test.setTimeout(90_000);
  test('simulateFailure → PAYMENT_FAILED → повторная оплата успешна', async ({ authedPage: page }) => {
    const guard = watchPage(page);
    guard.allow(/\/api\/orders\/[\da-f-]+\/payments/, [400, 402, 409, 500]);

    await openFirstPizzaFromCatalog(page);
    await configureProduct(page, 1);
    await addConfiguredProductToCart(page);

    await page.goto('/checkout');
    await page.getByLabel('Телефон').fill('+79001234567');
    await page.getByRole('button', { name: 'Рассчитать заказ' }).click();
    await expect(page.locator('.checkout__calc')).toBeVisible();

    // Оплата онлайн выбрана по умолчанию → после подтверждения редирект на страницу заказа.
    await page.locator('label.chip', { hasText: 'Онлайн (демо)' }).click();
    await page.getByRole('button', { name: /Подтвердить ·/ }).click();
    await expect(page).toHaveURL(/\/orders\/[\da-f-]+/);

    // Заказ ждёт оплаты, доступен блок онлайн-оплаты.
    await expect(page.locator('.status-badge', { hasText: 'Ожидает оплаты' }).first()).toBeVisible();
    const paymentSection = page.getByRole('region', { name: 'Онлайн-оплата' });
    await expect(paymentSection).toBeVisible();

    // Демонстрационный сбой оплаты.
    await paymentSection.getByRole('button', { name: 'Показать сбой оплаты' }).click();
    await expect(page.locator('.status-badge', { hasText: 'Ошибка оплаты' }).first()).toBeVisible();

    // Повторная оплата со страницы заказа — успешна.
    await paymentSection.getByRole('button', { name: /Оплатить/ }).click();
    await expect(page.locator('.status-badge', { hasText: 'Оплачен' })).toBeVisible();
    await expect(page.locator('.status-badge', { hasText: 'Ожидает подтверждения' })).toBeVisible();
    // Блок оплаты скрывается — платёж завершён.
    await expect(paymentSection).toHaveCount(0);

    guard.assertClean();
  });
});
