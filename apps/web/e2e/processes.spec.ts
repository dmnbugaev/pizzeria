import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiToken, newRoleContext, watchPage, USERS } from './support/helpers';

const API_BASE = process.env.E2E_API_BASE ?? 'http://localhost:3001/api';

/** Свежий заказ через API — нужен для runtime-подсветки элементов BPMN. */
async function createOrderViaApi(request: APIRequestContext): Promise<{ orderId: string; token: string }> {
  const token = await apiToken(USERS.customer);
  const headers = { Authorization: `Bearer ${token}` };

  const products = await request.get(`${API_BASE}/products?limit=5`);
  const product = ((await products.json()) as { items: { id: string; isAvailable: boolean }[] }).items.find(
    (item) => item.isAvailable,
  );
  expect(product, 'в каталоге должен быть доступный товар').toBeTruthy();

  await request.post(`${API_BASE}/cart/items`, {
    headers,
    data: { productId: product!.id, quantity: 1 },
  });
  const cart = await request.get(`${API_BASE}/cart`, { headers });
  const cartId = ((await cart.json()) as { id: string }).id;

  const quote = await request.post(`${API_BASE}/checkout/quote`, {
    headers,
    data: {
      cartId,
      fulfillmentMethod: 'PICKUP',
      contact: { customerName: 'E2E Процессы', phone: '+79001234567' },
    },
  });
  expect([200, 201]).toContain(quote.status());
  const quoteId = ((await quote.json()) as { id: string }).id;

  const confirm = await request.post(`${API_BASE}/checkout/confirm`, {
    headers,
    data: { quoteId, paymentMethod: 'ON_RECEIPT', idempotencyKey: crypto.randomUUID() },
  });
  expect([200, 201]).toContain(confirm.status());
  const orderId = ((await confirm.json()) as { orderId: string }).orderId;
  return { orderId, token };
}

/**
 * Бизнес-процессы: рендер обеих BPMN-диаграмм и runtime-подсветка
 * элементов по событиям конкретного заказа (?orderId=…).
 */
test.describe('Бизнес-процессы (BPMN)', () => {
  // Свежие логины с retry при 429 (throttle /auth/login 10/мин) могут
  // занять десятки секунд в полном прогоне — запас по таймауту.
  test.setTimeout(120_000);

  test('все диаграммы из списка рендерятся', async ({ page }) => {
    const guard = watchPage(page);

    await page.goto('/processes');
    await expect(page.getByRole('heading', { level: 1, name: 'Бизнес-процессы (BPMN)' })).toBeVisible();

    const picker = page.getByRole('group', { name: 'Выбор процесса' });
    const chips = picker.locator('label.chip');
    // Список процессов подгружается асинхронно — ждём первый чип перед подсчётом.
    await expect(chips.first()).toBeVisible();
    const count = await chips.count();
    expect(count, 'ожидаются минимум два процесса').toBeGreaterThanOrEqual(2);

    for (let i = 0; i < count; i += 1) {
      await chips.nth(i).click();
      // bpmn-js рендерит SVG внутри контейнера диаграммы.
      await expect(page.locator('.processes-page__canvas svg[data-element-id]')).toBeVisible();
    }

    guard.assertClean();
  });

  test('runtime-подсветка элементов по событиям заказа', async ({ browser, request }) => {
    const { orderId, token } = await createOrderViaApi(request);

    // События процесса записываются асинхронно после confirm. Страница
    // запрашивает их один раз при загрузке диаграммы — ждём появления
    // событий через API, иначе получим гонку «пустая подсветка».
    // Токен заказа переиспользуем — лишний логин грузит throttle /auth/login.
    await expect
      .poll(
        async () => {
          const response = await request.get(`${API_BASE}/processes/events`, {
            headers: { Authorization: `Bearer ${token}` },
            params: { processId: 'order-processing', orderId },
          });
          if (!response.ok()) return -1;
          return ((await response.json()) as unknown[]).length;
        },
        { message: 'события процесса для заказа должны быть записаны', timeout: 15_000 },
      )
      .toBeGreaterThan(0);

    const context = await newRoleContext(browser, 'customer');
    const page = await context.newPage();
    const guard = watchPage(page);
    await page.goto(`/processes?orderId=${orderId}`);

    await expect(page.locator('.processes-page__canvas svg[data-element-id]')).toBeVisible();
    // Информационная заметка о подсветке по событиям заказа.
    await expect(page.getByRole('status').filter({ hasText: 'Подсвечены элементы' })).toBeVisible();
    // События заказа существуют — маркеры должны быть поставлены на диаграмму.
    await expect(page.locator('.processes-page__canvas .bpmn-highlight').first()).toBeAttached();

    guard.assertClean();
    await context.close();
  });
});
