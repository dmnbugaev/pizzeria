import { expect } from '@playwright/test';
import { allowStaffCart403, roleTest, watchPage } from './support/helpers';

const test = roleTest('admin');

/**
 * Админ-панель, раздел «Заказы»: набор кнопок действий строго
 * соответствует текущему статусу заказа (вне статуса кнопок нет).
 */
test.describe('Админ-панель: действия с заказами по статусу', () => {
  test('кнопки действий соответствуют статусу, получению и оплате', async ({ authedPage: page }) => {
    const guard = watchPage(page);
    allowStaffCart403(guard);

    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Админ-панель' })).toBeVisible();

    await page.getByRole('tab', { name: 'Заказы' }).click();
    const table = page.getByRole('region', { name: 'Управление заказами' });
    await expect(table).toBeVisible();

    const rows = table.getByRole('row').filter({ has: page.locator('td') });
    const count = await rows.count();
    expect(count, 'в демо-данных должны быть заказы').toBeGreaterThan(0);

    for (let i = 0; i < count; i += 1) {
      const row = rows.nth(i);
      const status = (await row.locator('td[data-label="Статус"] .status-badge').textContent())?.trim() ?? '';
      const fulfillment = (await row.locator('td[data-label="Получение"]').textContent())?.trim() ?? '';
      const payment = (await row.locator('td[data-label="Оплата"] .status-badge').textContent())?.trim() ?? '';
      const actions = await row.locator('td[data-label="Действия"] button').allTextContents();

      const context = `строка ${i + 1}: статус «${status}», получение «${fulfillment}», оплата «${payment}»`;
      switch (status) {
        case 'Ожидает подтверждения':
          expect(actions, context).toEqual(['Подтвердить', 'Отклонить']);
          break;
        case 'Требуется решение проблемы':
          expect(actions, context).toEqual(['Проблема решена']);
          break;
        case 'Готов':
          if (fulfillment === 'Доставка') expect(actions, context).toEqual(['Назначить курьера']);
          else if (payment === 'Оплачен') expect(actions, context).toEqual(['Подтвердить выдачу']);
          else expect(actions, context).toEqual([]);
          break;
        case 'Отменён':
        case 'Отклонён':
          if (payment === 'Возврат обрабатывается' || payment === 'Ошибка возврата') {
            expect(actions, context).toEqual(['Оформить возврат']);
          } else {
            expect(actions, context).toEqual([]);
          }
          break;
        default:
          expect(actions, context).toEqual([]);
          break;
      }
    }

    guard.assertClean();
  });
});
