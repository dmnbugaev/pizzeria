<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useOrdersStore } from '~/stores/orders';
import { useAuthStore } from '~/stores/auth';
import { useSse, type SseEnvelope } from '~/composables/useSse';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { formatDateTime, formatPrice } from '~/utils/format';
import { orderStatusLabels } from '@anime-pizza/contracts';
import type { OrderStatus } from '~/types/api';

const route = useRoute();
const orders = useOrdersStore();
const auth = useAuthStore();
const { announce } = useLiveAnnouncer();

const orderId = String(route.params.id);
const pageError = ref('');
const cancelling = ref(false);
const paying = ref(false);
const paymentError = ref('');
const api = useApi();
let paymentKey = crypto.randomUUID();
const canPay = computed(() => orders.current?.paymentMethod === 'ONLINE' && ['PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(orders.current.status));

async function pay(simulateFailure = false) {
  if (!orders.current || paying.value) return;
  paying.value = true;
  paymentError.value = '';
  try {
    await api.post(`/orders/${orderId}/payments`, { idempotencyKey: paymentKey, simulateFailure });
    await load();
    paymentKey = crypto.randomUUID();
  } catch (error) {
    paymentError.value = describeError(error);
  } finally {
    paying.value = false;
  }
}

useHead(() => ({
  title: orders.current ? `Заказ ${orders.current.number} — Anime Pizza` : 'Заказ — Anime Pizza',
}));

// Полный порядок жизненного цикла для таймлайна-прогресса.
const TIMELINE: OrderStatus[] = [
  'CREATED',
  'PENDING_PAYMENT',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'COOKING',
  'QUALITY_CHECK',
  'PACKAGING',
  'READY',
  'DELIVERING',
  'COMPLETED',
];

const currentIndex = computed(() => {
  const status = orders.current?.status;
  if (!status) return -1;
  return TIMELINE.indexOf(status);
});

const isTerminal = computed(() => {
  const status = orders.current?.status;
  return status === 'CANCELLED' || status === 'REJECTED' || status === 'PAYMENT_FAILED';
});

const canCancel = computed(() => {
  const status = orders.current?.status;
  return !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(status ?? '');
});

async function load() {
  pageError.value = '';
  const result = await orders.fetchOrder(orderId);
  pageError.value = result ? '' : (orders.error ?? 'Заказ не найден');
}

// SSE: живые обновления статуса заказа с ресинхронизацией после разрыва.
const ssePath = computed(() => (auth.isAuthenticated ? endpoints.orders.events(orderId) : null));
const { connected } = useSse(ssePath, {
  onEvent(event: SseEnvelope) {
    const status = typeof event.payload?.status === 'string' ? (event.payload.status as OrderStatus) : null;
    const version = typeof event.orderVersion === 'number' ? event.orderVersion : null;
    if (status && version !== null) {
      orders.applyEvent(orderId, status, version, typeof event.payload?.message === 'string' ? event.payload.message : undefined);
      const label = orderStatusLabels[status] ?? status;
      announce(`Статус заказа: ${label}`);
    }
  },
  onResync: load,
});

async function cancel() {
  if (!orders.current || cancelling.value) return;
  cancelling.value = true;
  try {
    await orders.cancelOrder(orderId, orders.current.version);
    announce('Заказ отменён');
  } catch (e) {
    pageError.value = describeError(e);
  } finally {
    cancelling.value = false;
  }
}

watch(
  () => auth.ready,
  (ready) => {
    if (ready && !auth.isAuthenticated) void navigateTo('/login');
  },
  { immediate: true },
);

onMounted(load);
</script>

<template>
  <div class="order-page">
    <nav aria-label="Хлебные крошки" class="breadcrumbs">
      <NuxtLink to="/account">Личный кабинет</NuxtLink>
      <span aria-hidden="true"> / </span>
      <span aria-current="page">Заказ</span>
    </nav>

    <StateBlock v-if="orders.loading && !orders.current" status="loading" title="Ищем заказ…" />
    <StateBlock v-else-if="pageError && !orders.current" status="error" :message="pageError" @retry="load" />

    <template v-else-if="orders.current">
      <header class="order-page__head panel-ink">
        <div>
          <h1 class="fluid-h2 order-page__title">Заказ {{ orders.current.number }}</h1>
          <p class="order-page__date">{{ formatDateTime(orders.current.createdAt) }}</p>
        </div>
        <div class="order-page__badges">
          <StatusBadge :status="orders.current.status" />
          <StatusBadge :status="orders.current.paymentStatus" kind="payment" />
        </div>
        <p class="order-page__live" role="status">
          <span class="live-dot" :class="{ 'live-dot--on': connected }" aria-hidden="true" />
          {{ connected ? 'Обновления в реальном времени' : 'Соединение с потоком обновлений…' }}
        </p>
      </header>

      <p v-if="pageError" class="error-msg" role="alert">{{ pageError }}</p>

      <section v-if="canPay" class="panel-ink order-block" aria-labelledby="online-payment-title">
        <h2 id="online-payment-title">Онлайн-оплата</h2>
        <p>Демонстрационный платёжный сервис спишет {{ formatPrice(orders.current.total) }}.</p>
        <button type="button" class="btn btn--primary" :disabled="paying" @click="pay(false)">
          {{ paying ? 'Обрабатываем платёж…' : `Оплатить ${formatPrice(orders.current.total)}` }}
        </button>
        <button type="button" class="btn btn--ghost" :disabled="paying" @click="pay(true)">Показать сбой оплаты</button>
        <p v-if="paymentError" class="error-msg" role="alert">{{ paymentError }}</p>
      </section>

      <!-- Прогресс -->
      <!-- tabindex="0": на mobile область скроллится горизонтально — даём
           keyboard-фокус и видимый focus-visible outline (глобальный). -->
      <section class="panel-ink order-progress" aria-labelledby="progress-title" role="region" tabindex="0">
        <h2 id="progress-title" class="visually-hidden">Прогресс заказа</h2>
        <ol v-if="!isTerminal" class="order-progress__steps">
          <li
            v-for="(status, index) in TIMELINE"
            :key="status"
            class="order-progress__step"
            :class="{
              'order-progress__step--done': index < currentIndex,
              'order-progress__step--current': index === currentIndex,
            }"
            :aria-current="index === currentIndex ? 'step' : undefined"
          >
            <span class="order-progress__dot" aria-hidden="true" />
            <span class="order-progress__label">{{ orderStatusLabels[status] ?? status }}</span>
          </li>
        </ol>
        <p v-else class="order-progress__terminal">
          Заказ завершён со статусом «{{ orderStatusLabels[orders.current.status] ?? orders.current.status }}».
        </p>
        <p v-if="orders.current.predictedCompletionAt" class="order-progress__eta">
          Ожидаемое время готовности: {{ formatDateTime(orders.current.predictedCompletionAt) }}
        </p>
      </section>

      <div class="order-page__grid">
        <!-- Состав -->
        <section class="panel-ink order-block" aria-labelledby="items-title">
          <h2 id="items-title">Состав</h2>
          <ul class="order-block__items">
            <li v-for="item in orders.current.items" :key="item.id">
              <div>
                <strong>{{ item.productName }}</strong> × {{ item.quantity }}
              </div>
              <span>{{ formatPrice(item.lineTotal) }}</span>
            </li>
          </ul>
          <dl class="order-block__money">
            <div>
              <dt>Сумма</dt>
              <dd>{{ formatPrice(orders.current.subtotal) }}</dd>
            </div>
            <div>
              <dt>Скидка</dt>
              <dd>−{{ formatPrice(orders.current.discount) }}</dd>
            </div>
            <div>
              <dt>Доставка</dt>
              <dd>{{ formatPrice(orders.current.deliveryCost) }}</dd>
            </div>
            <div class="order-block__total">
              <dt>Итого</dt>
              <dd>{{ formatPrice(orders.current.total) }}</dd>
            </div>
          </dl>
        </section>

        <!-- Детали -->
        <section class="panel-ink order-block" aria-labelledby="details-title">
          <h2 id="details-title">Детали</h2>
          <dl class="order-block__details">
            <div>
              <dt>Получение</dt>
              <dd>{{ orders.current.fulfillmentMethod === 'DELIVERY' ? 'Доставка' : 'Самовывоз' }}</dd>
            </div>
            <div v-if="orders.current.address">
              <dt>Адрес</dt>
              <dd>{{ orders.current.address }}</dd>
            </div>
            <div>
              <dt>Оплата</dt>
              <dd>{{ orders.current.paymentMethod === 'ONLINE' ? 'Онлайн' : 'При получении' }}</dd>
            </div>
            <div>
              <dt>Получатель</dt>
              <dd>{{ orders.current.customerName }}, {{ orders.current.phone }}</dd>
            </div>
            <div v-if="orders.current.comment">
              <dt>Комментарий</dt>
              <dd>{{ orders.current.comment }}</dd>
            </div>
          </dl>
          <button
            v-if="canCancel"
            type="button"
            class="btn btn--ghost btn--sm"
            :disabled="cancelling"
            @click="cancel"
          >
            {{ cancelling ? 'Отменяем…' : 'Отменить заказ' }}
          </button>
        </section>
      </div>

      <!-- Таймлайн событий -->
      <section aria-labelledby="events-title" class="order-events">
        <h2 id="events-title" class="fluid-h2">История заказа</h2>
        <ol class="order-events__list">
          <li v-for="event in [...orders.current.events].reverse()" :key="event.eventId" class="order-events__item panel-ink">
            <div class="order-events__meta">
              <strong v-if="event.status">{{ orderStatusLabels[event.status] ?? event.status }}</strong>
              <time :datetime="event.occurredAt">{{ formatDateTime(event.occurredAt) }}</time>
            </div>
            <p class="order-events__message">{{ event.message }}</p>
          </li>
        </ol>
      </section>
    </template>
  </div>
</template>

<style scoped>
.breadcrumbs {
  font-size: 0.9rem;
  opacity: 0.8;
}

.breadcrumbs a {
  color: inherit;
}

.order-page__head {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  padding: 1.25rem 1.5rem;
  background: var(--color-cream);
  margin-top: 1rem;
}

.order-page__title {
  margin: 0;
}

.order-page__date {
  margin: 0.25rem 0 0;
  opacity: 0.75;
}

.order-page__badges {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.order-page__live {
  margin: 0 0 0 auto;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.85rem;
  opacity: 0.8;
}

.live-dot {
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 50%;
  border: 2px solid var(--color-graphite);
  background: #ffd6d6;
}

.live-dot--on {
  background: #7ed957;
}

.order-progress {
  margin-top: 1.25rem;
  padding: 1.25rem 1.5rem;
  background: var(--color-paper);
  overflow-x: auto;
}

.order-progress__steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: 0.25rem;
  min-width: max-content;
}

.order-progress__step {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
  flex: 1;
  min-width: 5.5rem;
  position: relative;
  opacity: 0.45;
}

.order-progress__step::before {
  content: '';
  position: absolute;
  top: 0.55rem;
  left: -50%;
  width: 100%;
  height: 3px;
  background: var(--color-graphite);
}

.order-progress__step:first-child::before {
  display: none;
}

.order-progress__step--done,
.order-progress__step--current {
  opacity: 1;
}

.order-progress__dot {
  width: 1.1rem;
  height: 1.1rem;
  border-radius: 50%;
  border: 3px solid var(--color-graphite);
  background: var(--color-paper);
  position: relative;
  z-index: 1;
}

.order-progress__step--done .order-progress__dot {
  background: var(--color-golden);
}

.order-progress__step--current .order-progress__dot {
  background: var(--color-primary);
  animation: wiggle 1.2s ease-in-out infinite;
}

.order-progress__label {
  font-size: 0.72rem;
  font-weight: 700;
  text-align: center;
}

.order-progress__terminal,
.order-progress__eta {
  margin: 0.5rem 0 0;
}

.order-page__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  gap: 1.25rem;
  margin-top: 1.25rem;
}

.order-block {
  padding: 1.25rem 1.5rem;
  background: var(--color-paper);
}

.order-block h2 {
  margin: 0 0 0.75rem;
  font-family: var(--font-display);
  font-size: 1.05rem;
  font-weight: 800;
}

.order-block__items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
}

.order-block__items li {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.order-block__money,
.order-block__details {
  margin: 0.9rem 0 0;
  padding-top: 0.75rem;
  border-top: 2px dashed rgb(32 32 39 / 0.3);
  display: grid;
  gap: 0.4rem;
}

.order-block__money > div,
.order-block__details > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.order-block__money dt,
.order-block__details dt {
  opacity: 0.75;
}

.order-block__money dd,
.order-block__details dd {
  margin: 0;
  font-weight: 700;
}

.order-block__total {
  font-family: var(--font-display);
  font-size: 1.05rem;
}

.order-block .btn {
  margin-top: 1rem;
}

.order-events {
  margin-top: 2rem;
}

.order-events__list {
  list-style: none;
  margin: 1rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}

.order-events__item {
  padding: 0.9rem 1.25rem;
  background: var(--color-paper);
}

.order-events__meta {
  display: flex;
  gap: 1rem;
  justify-content: space-between;
  flex-wrap: wrap;
}

.order-events__meta time {
  opacity: 0.65;
  font-size: 0.85rem;
}

.order-events__message {
  margin: 0.3rem 0 0;
}
</style>
