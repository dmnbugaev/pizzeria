<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '~/stores/auth';
import { useOrdersStore } from '~/stores/orders';
import { useNotificationsStore } from '~/stores/notifications';
import { roleLabels } from '@anime-pizza/contracts';
import { describeError } from '~/utils/api-error';
import { formatDateTime, formatPrice } from '~/utils/format';
import type { OrderSummary } from '~/types/api';

useHead({ title: 'Личный кабинет — Anime Pizza' });

const auth = useAuthStore();
const orders = useOrdersStore();
const notifications = useNotificationsStore();
const { announce } = useLiveAnnouncer();

const pageError = ref('');
const pendingOrderId = ref<string | null>(null);

const canCancel = (order: OrderSummary) => ['CREATED', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION'].includes(order.status);

async function load() {
  pageError.value = '';
  await orders.fetchOrders();
  pageError.value = orders.error ?? '';
}

async function cancel(order: OrderSummary) {
  pendingOrderId.value = order.id;
  try {
    await orders.cancelOrder(order.id, order.version);
    announce(`Заказ ${order.number} отменён`);
    await load();
  } catch (e) {
    announce(describeError(e));
  } finally {
    pendingOrderId.value = null;
  }
}

async function repeat(order: OrderSummary) {
  pendingOrderId.value = order.id;
  try {
    await orders.repeatOrder(order.id);
    announce(`Заказ ${order.number} повторён — позиции в корзине`);
    await navigateTo('/cart');
  } catch (e) {
    announce(describeError(e));
  } finally {
    pendingOrderId.value = null;
  }
}

async function logout() {
  await auth.logout();
  announce('Вы вышли из аккаунта');
  await navigateTo('/');
}

// Восстановление сессии идёт в app.vue; здесь ждём готовности и редиректим гостей.
watch(
  () => auth.ready,
  (ready) => {
    if (ready && !auth.isAuthenticated) void navigateTo('/login');
    if (ready && auth.isAuthenticated) void load();
  },
  { immediate: true },
);

onMounted(() => {
  if (auth.ready && auth.isAuthenticated) void load();
});

const userRoleLabel = computed(() => (auth.user ? (roleLabels[auth.user.role] ?? auth.user.role) : ''));
</script>

<template>
  <div v-if="auth.isAuthenticated && auth.user" class="account">
    <h1 class="fluid-h1">Личный кабинет</h1>

    <section class="account__profile panel-ink" aria-labelledby="profile-title">
      <MascotAki :size="96" mood="happy" />
      <div>
        <h2 id="profile-title" class="account__name">{{ auth.user.name }}</h2>
        <p class="account__meta">{{ auth.user.email }} · {{ userRoleLabel }}</p>
      </div>
      <div class="account__actions">
        <NuxtLink v-if="auth.role === 'ADMIN'" to="/admin" class="btn btn--ghost btn--sm">Админ-панель</NuxtLink>
        <NuxtLink v-if="auth.role === 'KITCHEN'" to="/kitchen" class="btn btn--ghost btn--sm">Экран кухни</NuxtLink>
        <NuxtLink v-if="auth.role === 'COURIER'" to="/courier" class="btn btn--ghost btn--sm">Заказы курьера</NuxtLink>
        <button type="button" class="btn btn--ghost btn--sm" @click="logout">Выйти</button>
      </div>
    </section>

    <section aria-labelledby="orders-title" class="account__section">
      <h2 id="orders-title" class="fluid-h2">Мои заказы</h2>

      <StateBlock v-if="orders.loading" status="loading" title="Собираем историю…" />
      <StateBlock v-else-if="pageError" status="error" :message="pageError" @retry="load" />
      <StateBlock v-else-if="orders.orders.length === 0" status="empty" title="Заказов пока нет" message="Самое время это исправить.">
        <NuxtLink to="/catalog" class="btn btn--primary btn--sm">Выбрать пиццу</NuxtLink>
      </StateBlock>

      <div v-else class="table-wrapper" tabindex="0" role="region" aria-label="История заказов">
        <table>
          <thead>
            <tr>
              <th scope="col">Номер</th>
              <th scope="col">Дата</th>
              <th scope="col">Статус</th>
              <th scope="col">Позиций</th>
              <th scope="col">Сумма</th>
              <th scope="col">Действия</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="order in orders.orders" :key="order.id">
              <td data-label="Номер">
                <NuxtLink :to="`/orders/${order.id}`" class="account__order-link">{{ order.number }}</NuxtLink>
              </td>
              <td data-label="Дата">{{ formatDateTime(order.createdAt) }}</td>
              <td data-label="Статус"><StatusBadge :status="order.status" /></td>
              <td data-label="Позиций">{{ order.itemsCount }}</td>
              <td data-label="Сумма">{{ formatPrice(order.total) }}</td>
              <td data-label="Действия">
                <div class="account__row-actions">
                  <button
                    v-if="canCancel(order)"
                    type="button"
                    class="btn btn--ghost btn--sm"
                    :disabled="pendingOrderId === order.id"
                    @click="cancel(order)"
                  >
                    Отменить
                  </button>
                  <button
                    type="button"
                    class="btn btn--ghost btn--sm"
                    :disabled="pendingOrderId === order.id"
                    @click="repeat(order)"
                  >
                    Повторить
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="notifications.items.length > 0" aria-labelledby="notifications-title" class="account__section">
      <div class="account__section-head">
        <h2 id="notifications-title" class="fluid-h2">Уведомления</h2>
        <button type="button" class="btn btn--ghost btn--sm" @click="notifications.clearAll()">Очистить</button>
      </div>
      <ul class="account__notifications">
        <li
          v-for="item in notifications.items"
          :key="item.id"
          class="panel-ink account__notification"
          :class="{ 'account__notification--unread': item.readAt === null }"
        >
          <div>
            <p class="account__notification-title">{{ item.title }}</p>
            <p class="account__notification-body">{{ item.body }}</p>
            <p class="account__notification-date">{{ formatDateTime(item.createdAt) }}</p>
          </div>
          <button
            v-if="item.readAt === null"
            type="button"
            class="btn btn--ghost btn--sm"
            @click="notifications.markRead(item.id)"
          >
            Прочитано
          </button>
        </li>
      </ul>
    </section>
  </div>

  <StateBlock v-else status="loading" title="Проверяем сессию…" />
</template>

<style scoped>
.account h1 {
  margin-top: 0.5rem;
}

.account__profile {
  display: flex;
  align-items: center;
  gap: 1.25rem;
  padding: 1.25rem 1.5rem;
  background: var(--color-cream);
  flex-wrap: wrap;
}

.account__name {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 800;
}

.account__meta {
  margin: 0.25rem 0 0;
  opacity: 0.75;
}

.account__actions {
  margin-left: auto;
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.account__section {
  margin-top: 2.5rem;
}

.account__section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}

.account__order-link {
  font-weight: 800;
}

.account__row-actions {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.account__notifications {
  list-style: none;
  margin: 1rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}

.account__notification {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 1.25rem;
  background: var(--color-paper);
}

.account__notification--unread {
  background: var(--color-cream);
  border-color: var(--color-primary);
}

.account__notification-title {
  margin: 0;
  font-weight: 800;
}

.account__notification-body {
  margin: 0.2rem 0 0;
  font-size: 0.9rem;
}

.account__notification-date {
  margin: 0.3rem 0 0;
  font-size: 0.8rem;
  opacity: 0.65;
}
</style>
