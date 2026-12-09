import { expect, request as playwrightRequest, test as base, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Общие хелперы e2e-спек Anime Pizza.
 * Демо-учётки синтетические, только для локального стенда.
 * Токены и пароли никогда не попадают в вывод/ошибки тестов.
 *
 * Авторизация: на каждый тест — свежий API-логин роли (с retry при 429,
 * /auth/login ограничен throttle 10/мин). Переиспользовать refresh-cookie
 * между тестами НЕЛЬЗЯ: у API ротация refresh-токенов с reuse detection —
 * повтор старой cookie отзывает всю session family.
 */

const API_BASE = process.env.E2E_API_BASE ?? 'http://localhost:3001/api';
const WEB_ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

export const USERS = {
  customer: 'customer@anime-pizza.local',
  admin: 'admin@anime-pizza.local',
  kitchen: 'kitchen@anime-pizza.local',
  courier: 'courier@anime-pizza.local',
} as const;

export type Role = keyof typeof USERS;

const PASSWORD = process.env.E2E_DEMO_PASSWORD ?? 'AnimePizza2026!';

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

/** Логин через API с ожиданием окна throttle при 429. Возвращает refresh-cookie. */
async function apiLoginCookie(email: string): Promise<{ name: string; value: string; path: string; expires: number }> {
  const context = await playwrightRequest.newContext();
  try {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await context.post(`${API_BASE}/auth/login`, { data: { email, password: PASSWORD } });
      if (response.status() === 429) {
        const retryAfter = Number(response.headers()['retry-after'] ?? 0);
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 15_000);
        continue;
      }
      expect(response.ok(), `API-логин ${email}`).toBe(true);
      const state = await context.storageState();
      const cookie = state.cookies.find((c) => c.name === 'anime_pizza_refresh');
      expect(cookie, 'API-логин должен выставить refresh-cookie').toBeTruthy();
      return { name: cookie!.name, value: cookie!.value, path: cookie!.path, expires: cookie!.expires };
    }
    throw new Error(`API-логин ${email}: throttle 429 не снялся за 6 попыток`);
  } finally {
    await context.dispose();
  }
}

/** Изолированный браузерный контекст с активной сессией роли (cookie + флаг для restore()). */
export async function newRoleContext(browser: Browser, role: Role): Promise<BrowserContext> {
  const cookie = await apiLoginCookie(USERS[role]);
  return browser.newContext({
    storageState: {
      cookies: [
        {
          name: cookie.name,
          value: cookie.value,
          domain: 'localhost',
          path: cookie.path,
          expires: cookie.expires,
          httpOnly: true,
          secure: false,
          sameSite: 'Lax',
        },
      ],
      origins: [{ origin: WEB_ORIGIN, localStorage: [{ name: 'anime_pizza_has_session', value: '1' }] }],
    },
  });
}

/**
 * Фикстура authedPage: страница в изолированном контексте с сессией роли.
 * Использование: const test = roleTest('customer'); test('...', async ({ authedPage }) => …)
 */
export function roleTest(role: Role) {
  return base.extend<{ authedPage: Page }>({
    authedPage: async ({ browser }, use) => {
      const context = await newRoleContext(browser, role);
      const page = await context.newPage();
      try {
        await use(page);
      } finally {
        await context.close();
      }
    },
  });
}

/** Access-токен через свежий API-логин с retry при 429 (для подготовки данных; не логируется). */
export async function apiToken(email: string): Promise<string> {
  const context = await playwrightRequest.newContext();
  try {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await context.post(`${API_BASE}/auth/login`, { data: { email, password: PASSWORD } });
      if (response.status() === 429) {
        const retryAfter = Number(response.headers()['retry-after'] ?? 0);
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 15_000);
        continue;
      }
      expect(response.ok(), `API-логин ${email}`).toBe(true);
      return ((await response.json()) as { accessToken: string }).accessToken;
    }
    throw new Error(`API-логин ${email}: throttle 429 не снялся за 6 попыток`);
  } finally {
    await context.dispose();
  }
}

/** Сбор отложенной оплаты (ON_RECEIPT → DEFERRED → PAID). В UI действия нет — только API. */
export async function apiCollectDeferredPayment(orderId: string): Promise<void> {
  const token = await apiToken(USERS.admin);
  const context = await playwrightRequest.newContext();
  try {
    const response = await context.post(`${API_BASE}/orders/${orderId}/collect-payment`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { idempotencyKey: crypto.randomUUID(), simulateFailure: false },
    });
    expect([200, 201], 'collect-payment должен завершиться успехом').toContain(response.status());
  } finally {
    await context.dispose();
  }
}

/** Вход через реальную форму логина. Завершается на /account. При 429 (throttle /auth/login) повторяет отправку как пользователь. */
export async function loginViaUi(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.getByLabel('Эл. почта').fill(email);
    await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
    const responsePromise = page.waitForResponse(
      (response) => response.url().includes('/api/auth/login') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Войти' }).click();
    const response = await responsePromise;
    if (response.status() !== 429) break;
    const retryAfter = Number(response.headers()['retry-after'] ?? 0);
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 20_000);
  }
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Личный кабинет' })).toBeVisible();
}

/**
 * Страж консоли и сети: собирает console-ошибки, pageerror и неудачные
 * HTTP-ответы. В конце теста assertClean сверяет собранное с allowlist
 * явно ожидаемых negative-ответов.
 *
 * Заведомо не считаются дефектами:
 *  - «Failed to load resource» в консоли — дубль сетевого события;
 *  - net::ERR_ABORTED — отмена fetch/SSE при SPA-навигации и закрытии страницы.
 */
export interface PageGuard {
  /** Разрешить HTTP-статусы для URL, совпадающих с шаблоном (negative-сценарии). */
  allow(urlPattern: RegExp, statuses: number[]): void;
  assertClean(): void;
}

export function watchPage(page: Page): PageGuard {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const badResponses: string[] = [];
  const allowed: { pattern: RegExp; statuses: number[] }[] = [];

  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.text().startsWith('Failed to load resource')) return;
    consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => {
    pageErrors.push(String(error.message ?? error));
  });
  page.on('response', (response) => {
    const status = response.status();
    if (status < 400) return;
    const url = response.url();
    const isAllowed = allowed.some((rule) => rule.pattern.test(url) && rule.statuses.includes(status));
    if (!isAllowed) badResponses.push(`${status} ${url}`);
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? 'unknown';
    if (failure === 'net::ERR_ABORTED') return;
    badResponses.push(`FAILED(${failure}) ${request.url()}`);
  });

  return {
    allow(pattern, statuses) {
      allowed.push({ pattern, statuses });
    },
    assertClean() {
      const problems = [
        ...consoleErrors.map((e) => `console.error: ${e}`),
        ...pageErrors.map((e) => `pageerror: ${e}`),
        ...badResponses.map((e) => `network: ${e}`),
      ];
      expect(problems, 'в консоли и сети не должно быть неожиданных ошибок').toEqual([]);
    },
  };
}

/** 403 корзины для staff-ролей: app.vue запрашивает /cart для любого авторизованного, а API cart — CUSTOMER-only. */
export function allowStaffCart403(guard: PageGuard): void {
  guard.allow(/\/api\/cart$/, [403]);
}

/**
 * Открывает из каталога первую карточку пиццы с конфигуратором.
 * Комбо-наборы, напитки и закуски пропускаем: у них нет размеров/теста.
 */
export async function openFirstPizzaFromCatalog(page: Page): Promise<string> {
  await page.goto('/catalog');
  const cards = page.locator('.card-grid li');
  await expect(cards.first()).toBeVisible();
  const total = await cards.count();

  for (let i = 0; i < total; i += 1) {
    const card = cards.nth(i);
    const nameLink = card.locator('h3 a');
    const productName = (await nameLink.textContent())?.trim() ?? '';
    await nameLink.click();
    // Страница товара загружена, когда появился заголовок товара.
    await expect(page.getByRole('heading', { level: 1, name: productName })).toBeVisible();

    // Конфигуратор (группа «Размер») есть только у пицц.
    const isPizza = (await page.getByRole('group').filter({ hasText: 'Размер' }).count()) > 0;
    if (isPizza) return productName;
    await page.goBack();
    await expect(cards.first()).toBeVisible();
  }
  throw new Error('В каталоге не нашлось пиццы с конфигуратором');
}

/**
 * Конфигурация пиццы: последний (большой) размер, первый доп. ингредиент
 * и количество — через пользовательские контролы.
 */
export async function configureProduct(page: Page, quantity: number): Promise<void> {
  const sizeGroup = page.getByRole('group').filter({ hasText: 'Размер' }).first();
  await sizeGroup.locator('label.chip').last().click();

  const extraGroup = page.getByRole('group').filter({ hasText: 'Ингредиенты' }).first();
  const firstExtra = extraGroup.locator('label.chip--check').first();
  if (await firstExtra.isVisible()) await firstExtra.click();

  const increase = page.getByRole('button', { name: 'Количество пицц: увеличить' });
  for (let i = 1; i < quantity; i += 1) await increase.click();

  // Цена пересчитывается через API — ждём итоговую сумму.
  await expect(page.locator('.configurator__total strong')).toBeVisible();
  await expect(page.locator('.configurator__total strong')).not.toHaveText('—');
}

export async function addConfiguredProductToCart(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'В корзину' }).click();
  // Подтверждение добавления — бейдж корзины в шапке. На мобильном брейкпоинте
  // навигация свёрнута в меню «Меню», поэтому бейдж может быть не visible:
  // проверяем, что он появился в DOM и счётчик обновился (aria-label).
  const badge = page.locator('.cart-badge');
  await expect(badge).toBeAttached();
  await expect(badge).toHaveAttribute('aria-label', /в корзине \d+ позиц/);
}

/** Проверка отсутствия горизонтального скролла страницы (с ожиданием стабилизации раскладки). */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const root = document.scrollingElement ?? document.documentElement;
          return root.scrollWidth - root.clientWidth;
        }),
      { message: 'страница не должна скроллиться по горизонтали' },
    )
    .toBeLessThanOrEqual(1);
}
