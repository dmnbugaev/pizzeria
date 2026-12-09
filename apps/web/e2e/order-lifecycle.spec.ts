import { expect, test } from '@playwright/test';
import {
  addConfiguredProductToCart,
  allowStaffCart403,
  configureProduct,
  loginViaUi,
  newRoleContext,
  openFirstPizzaFromCatalog,
  watchPage,
  USERS,
} from './support/helpers';

/**
 * Сквозной жизненный цикл заказа самовывоза с отложенной оплатой:
 * customer: логин → каталог → конфигуратор → корзина → checkout (FIXED500,
 * ON_RECEIPT) → отслеживание заказа (DEFERRED) → финал «Выполнен».
 * admin: подтверждение заказа; сбор отложенной оплаты через UI
 * («Подтвердить получение оплаты» + диалог collect-payment); подтверждение выдачи.
 * kitchen: accept/start (Готовится) → complete (Проверка качества) →
 * quality fail (возврат в «Готовится») → repeat → pass (Упаковка) → ready.
 */
test.describe('Жизненный цикл заказа (customer → admin → kitchen)', () => {
  test.setTimeout(180_000);

  test('pickup + FIXED500 + deferred payment полный цикл', async ({ browser, page }) => {
    const customerGuard = watchPage(page);
    // UI-логин повторяет отправку при throttle 429 — ожидаемый negative-ответ.
    customerGuard.allow(/\/api\/auth\/login/, [429]);

    // --- Customer: логин и сборка заказа ---
    await loginViaUi(page, USERS.customer);

    await openFirstPizzaFromCatalog(page);
    await configureProduct(page, 3);
    await addConfiguredProductToCart(page);

    await page.goto('/cart');
    await expect(page.getByRole('heading', { level: 1, name: 'Корзина' })).toBeVisible();
    await expect(page.locator('.cart-item').first()).toBeVisible();
    await page.getByRole('link', { name: 'Оформить заказ' }).click();

    // --- Checkout: самовывоз, промокод FIXED500, оплата при получении ---
    await expect(page).toHaveURL(/\/checkout$/);
    await page.getByLabel('Телефон').fill('+79001234567');
    await page.getByLabel('Промокод (необязательно)').fill('FIXED500');
    await page.getByRole('button', { name: 'Рассчитать заказ' }).click();

    const calc = page.locator('.checkout__calc');
    await expect(calc).toBeVisible();
    await expect(calc.getByText('Скидка')).toBeVisible();
    // FIXED500 — фиксированная скидка 500 ₽.
    await expect(calc.locator('dd').nth(1)).toContainText('500');

    await page.locator('label.chip', { hasText: 'При получении' }).click();
    await page.getByRole('button', { name: /Подтвердить ·/ }).click();

    // --- Отслеживание: заказ с отложенной оплатой ---
    await expect(page).toHaveURL(/\/orders\/[\da-f-]+$/);
    const orderId = page.url().split('/orders/')[1] ?? '';
    expect(orderId).not.toBe('');
    const orderHeading = page.getByRole('heading', { level: 1, name: /Заказ AP-/ });
    await expect(orderHeading).toBeVisible();
    const orderNumber = ((await orderHeading.textContent()) ?? '').replace('Заказ', '').trim();
    expect(orderNumber).toMatch(/^AP-/);

    // Отложенная оплата: заказ ждёт подтверждения, платёж — при получении.
    await expect(page.locator('.status-badge', { hasText: 'Ожидает подтверждения' })).toBeVisible();
    await expect(page.locator('.status-badge', { hasText: 'Оплата при получении' })).toBeVisible();

    // Заказ виден и в истории личного кабинета (deferred tracking).
    await page.goto('/account');
    const accountRow = page.getByRole('row').filter({ hasText: orderNumber });
    await expect(accountRow).toBeVisible();
    await expect(accountRow.locator('.status-badge')).toHaveText('Ожидает подтверждения');

    // --- Admin: подтверждение заказа через UI ---
    const adminContext = await newRoleContext(browser, 'admin');
    const adminPage = await adminContext.newPage();
    const adminGuard = watchPage(adminPage);
    allowStaffCart403(adminGuard);

    await adminPage.goto('/admin');
    await adminPage.getByRole('tab', { name: 'Заказы' }).click();

    const adminRow = adminPage.getByRole('row').filter({ hasText: orderNumber });
    await expect(adminRow).toBeVisible();
    await expect(adminRow.locator('.status-badge').first()).toHaveText('Ожидает подтверждения');

    await adminRow.getByRole('button', { name: 'Подтвердить' }).click();
    const confirmDialog = adminPage.getByRole('dialog');
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(adminRow.locator('.status-badge').first()).toHaveText('Подтверждён');

    // --- Kitchen: готовка → проверка качества (fail → повтор → pass) → упаковка → готов ---
    const kitchenContext = await newRoleContext(browser, 'kitchen');
    const kitchenPage = await kitchenContext.newPage();
    const kitchenGuard = watchPage(kitchenPage);
    allowStaffCart403(kitchenGuard);

    await kitchenPage.goto('/kitchen');

    const card = kitchenPage.locator('.kitchen__card').filter({ hasText: orderNumber });
    await expect(card).toBeVisible();
    const badge = card.locator('.status-badge');

    // accept + start: CONFIRMED → COOKING (кнопки переходов приходят с backend).
    await card.getByRole('button', { name: 'Готовится' }).click();
    await expect(badge).toHaveText('Готовится');

    // complete cooking: COOKING → QUALITY_CHECK.
    await card.getByRole('button', { name: 'Проверка качества' }).click();
    await expect(badge).toHaveText('Проверка качества');

    // quality fail + repeat: QUALITY_CHECK → COOKING (переделка).
    await card.getByRole('button', { name: 'Готовится' }).click();
    await expect(badge).toHaveText('Готовится');

    // повторная готовка и проверка — на этот раз pass.
    await card.getByRole('button', { name: 'Проверка качества' }).click();
    await expect(badge).toHaveText('Проверка качества');
    await card.getByRole('button', { name: 'Упаковывается' }).click();
    await expect(badge).toHaveText('Упаковывается');

    // package → ready.
    await card.getByRole('button', { name: 'Готов', exact: true }).click();
    await expect(badge).toHaveText('Готов');
    // Переходов из READY у кухни нет — кнопки исчезают.
    await expect(card.getByRole('button')).toHaveCount(0);

    // --- Admin: сбор отложенной оплаты через UI (READY + самовывоз + ON_RECEIPT + DEFERRED) ---
    await adminPage.getByRole('tab', { name: 'Заказы' }).click();
    const readyRow = adminPage.getByRole('row').filter({ hasText: orderNumber });
    await expect(readyRow.locator('.status-badge').first()).toHaveText('Готов');
    await expect(readyRow.locator('.status-badge').nth(1)).toHaveText('Оплата при получении');
    await readyRow.getByRole('button', { name: 'Подтвердить получение оплаты' }).click();
    const collectDialog = adminPage.getByRole('dialog');
    await expect(collectDialog).toBeVisible();
    await collectDialog.getByRole('button', { name: 'Подтвердить получение оплаты' }).click();
    await expect(collectDialog).toBeHidden();
    await expect(readyRow.locator('.status-badge').nth(1)).toHaveText('Оплачен');

    // --- Admin: подтверждение выдачи самовывоза через UI (доступна после PAID) ---
    await readyRow.getByRole('button', { name: 'Подтвердить выдачу' }).click();
    const pickupDialog = adminPage.getByRole('dialog');
    await expect(pickupDialog).toBeVisible();
    await pickupDialog.getByRole('button', { name: 'Подтвердить выдачу' }).click();
    await expect(pickupDialog).toBeHidden();
    await expect(readyRow.locator('.status-badge').first()).toHaveText('Выполнен');

    adminGuard.assertClean();
    kitchenGuard.assertClean();
    await adminContext.close();
    await kitchenContext.close();

    // --- Customer: финальный статус в отслеживании (SSE или перезагрузка) ---
    await page.goto(`/orders/${orderId}`);
    await expect(page.locator('.status-badge', { hasText: 'Выполнен' })).toBeVisible();
    await expect(page.locator('.status-badge', { hasText: 'Оплачен' })).toBeVisible();

    customerGuard.assertClean();
  });
});
