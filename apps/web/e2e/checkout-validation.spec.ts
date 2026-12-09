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
 * Негативные сценарии оформления заказа с восстановлением:
 * невалидный контактный телефон и адрес вне зоны доставки.
 * Ожидаемый negative HTTP 400 от /checkout/quote разрешён явно.
 */
test.describe('Оформление заказа: валидация и восстановление', () => {
  test.setTimeout(90_000);
  test('невалидный телефон блокируется, после исправления расчёт проходит', async ({ authedPage: page }) => {
    const guard = watchPage(page);

    await openFirstPizzaFromCatalog(page);
    await configureProduct(page, 1);
    await addConfiguredProductToCart(page);

    await page.goto('/checkout');
    await expect(page.getByRole('heading', { level: 1, name: 'Оформление заказа' })).toBeVisible();

    const phone = page.getByLabel('Телефон');
    await phone.fill('123');
    await page.getByRole('button', { name: 'Рассчитать заказ' }).click();

    // Нативная валидация: форма не отправляется, расчёт не создаётся.
    await expect(phone).toHaveJSProperty('validity.valid', false);
    await expect(page.locator('.checkout__calc')).toHaveCount(0);

    // Восстановление: корректный телефон → расчёт успешен.
    await phone.fill('+79001234567');
    await page.getByRole('button', { name: 'Рассчитать заказ' }).click();
    await expect(page.locator('.checkout__calc')).toBeVisible();
    await expect(page.getByRole('button', { name: /Подтвердить ·/ })).toBeEnabled();

    guard.assertClean();
  });

  test('адрес вне зоны доставки: ошибка и восстановление через самовывоз', async ({ authedPage: page }) => {
    const guard = watchPage(page);
    // Ожидаемый negative-ответ: quote с неподдерживаемым адресом отклоняется (400/422).
    guard.allow(/\/api\/checkout\/quote/, [400, 422]);

    await openFirstPizzaFromCatalog(page);
    await configureProduct(page, 1);
    await addConfiguredProductToCart(page);

    await page.goto('/checkout');
    await page.getByLabel('Телефон').fill('+79001234567');

    await page.locator('label.chip', { hasText: 'Доставка' }).click();
    await page.getByLabel('Адрес').fill('Владивосток, Океанский проспект, 100');
    await page.getByRole('button', { name: 'Рассчитать заказ' }).click();

    const error = page.getByRole('alert');
    await expect(error).toContainText(/доставка недоступна/i);
    await expect(page.locator('.checkout__calc')).toHaveCount(0);

    // Восстановление: переключение на самовывоз сбрасывает адрес и даёт расчёт.
    await page.locator('label.chip', { hasText: 'Самовывоз' }).click();
    await page.getByRole('button', { name: 'Рассчитать заказ' }).click();
    await expect(page.locator('.checkout__calc')).toBeVisible();
    await expect(page.getByRole('button', { name: /Подтвердить ·/ })).toBeEnabled();

    guard.assertClean();
  });
});
