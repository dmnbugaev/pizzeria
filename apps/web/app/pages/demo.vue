<script setup lang="ts">
import { computed, ref } from 'vue';
import { orderStatusLabels } from '@anime-pizza/contracts';
import { useApi } from '~/composables/useApi';
import { describeError } from '~/utils/api-error';
import type { OrderStatus } from '~/types/api';

useHead({ title: 'Демо паттернов — Anime Pizza' });

interface PatternCard {
  name: string;
  kind: 'Порождающий' | 'Структурный' | 'Поведенческий';
  where: string;
  summary: string;
}

const patterns: PatternCard[] = [
  { name: 'Strategy', kind: 'Поведенческий', where: 'mathematical-model/pricing + estimation', summary: 'Две независимые иерархии: Standard/Promotional pricing и Pickup/Delivery estimation. Обе вызываются при quote.' },
  { name: 'Observer', kind: 'Поведенческий', where: 'business-processes/application + realtime/outbox', summary: 'Notification, Analytics, OrderHistory и KitchenQueue observers получают события после commit через outbox.' },
  { name: 'Factory Method', kind: 'Порождающий', where: 'payments/factory', summary: 'PaymentCreator определяет общую инициализацию; OnlinePaymentCreator и DeferredPaymentCreator создают разные handlers.' },
  { name: 'Abstract Factory', kind: 'Порождающий', where: 'fulfillment/domain/fulfillment.factory.ts', summary: 'PickupOrderFactory и DeliveryOrderFactory создают согласованные validator, estimator, handoff и process.' },
  { name: 'Decorator', kind: 'Структурный', where: 'catalog/domain + product-pricing.service.ts', summary: 'Дополнения оборачивают PizzaComponent и участвуют в серверном расчёте без двойного учёта.' },
  { name: 'Command', kind: 'Поведенческий', where: 'orders/domain + application/order-operations.service.ts', summary: 'Подтверждение, отмена, качество и доставка выполняются как команды с actor, version и persisted replay.' },
  { name: 'Singleton', kind: 'Порождающий', where: 'mathematical-model/config', summary: 'Единый process-local реестр версий и коэффициентов используется прогнозом; заказчики не хранятся в нём.' },
  { name: 'Facade', kind: 'Структурный', where: 'checkout/order-checkout.facade.ts', summary: 'OrderCheckoutFacade координирует quote, зону, стратегии, заказ, платёж, snapshots и outbox.' },
  { name: 'Adapter', kind: 'Структурный', where: 'integrations/demo-payments + telegram', summary: 'Несовместимые DemoPay и Telegram API переводятся в PaymentGateway и NotificationProvider.' },
  { name: 'Iterator', kind: 'Поведенческий', where: 'orders/domain/order-component.iterator.ts', summary: 'Depth-first обход standalone и вложенных комбо используется для ингредиентов и kitchen tasks.' },
  { name: 'Composite', kind: 'Структурный', where: 'orders/domain/order-component.ts', summary: 'SingleProduct и ComboProduct имеют общий контракт; фиксированная цена комбо не дублирует цены детей.' },
  { name: 'Template Method', kind: 'Поведенческий', where: 'fulfillment/domain/order-fulfillment.process.ts', summary: 'Общий skeleton VALIDATE → PAYMENT → HANDOFF → COMPLETE используется выдачей и доставкой.' },
  { name: 'State', kind: 'Поведенческий', where: 'orders/domain/order-state.ts', summary: '14 классов состояний заказа управляют действиями; восстановление выполняется из persisted status.' },
  { name: 'Proxy', kind: 'Структурный', where: 'orders/application/order-management.proxy.ts', summary: 'Проверяет роль, владельца и назначенного курьера перед RealOrderManagementService.' },
];

// --- Интерактивная State-машина заказа ---
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  CREATED: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CANCELLED'],
  PENDING_PAYMENT: ['PENDING_CONFIRMATION', 'PAYMENT_FAILED', 'CANCELLED'],
  PAYMENT_FAILED: ['PENDING_PAYMENT', 'CANCELLED'],
  PENDING_CONFIRMATION: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['COOKING', 'REQUIRES_RESOLUTION', 'CANCELLED'],
  COOKING: ['QUALITY_CHECK', 'REQUIRES_RESOLUTION', 'CANCELLED'],
  QUALITY_CHECK: ['PACKAGING', 'COOKING', 'REQUIRES_RESOLUTION', 'CANCELLED'],
  REQUIRES_RESOLUTION: ['CONFIRMED', 'CANCELLED'],
  PACKAGING: ['READY', 'REQUIRES_RESOLUTION', 'CANCELLED'],
  READY: ['DELIVERING', 'COMPLETED', 'CANCELLED'],
  DELIVERING: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
};

const STATUS_ORDER = Object.keys(TRANSITIONS) as OrderStatus[];

const activeStatus = ref<OrderStatus>('CREATED');
const allowedTargets = computed(() => TRANSITIONS[activeStatus.value]);
const api = useApi();
const fulfillmentType = ref<'PICKUP' | 'DELIVERY'>('PICKUP');
const paymentStatus = ref<'UNPAID' | 'PENDING' | 'PAID' | 'REFUNDED'>('UNPAID');
const demoResult = ref('');
const demoLoading = ref(false);
const adapterResult = ref('');
const adapterLoading = ref(false);

async function runAdapterDemo() {
  adapterLoading.value = true;
  adapterResult.value = '';
  try {
    const response = await api.post('/notifications/demo', { requestId: crypto.randomUUID() });
    adapterResult.value = JSON.stringify(response, null, 2);
  } catch (error) {
    adapterResult.value = describeError(error);
  } finally {
    adapterLoading.value = false;
  }
}

function actionForTarget(target: OrderStatus): string {
  const actions: Partial<Record<OrderStatus, string>> = {
    PENDING_PAYMENT: 'REQUEST_PAYMENT', PENDING_CONFIRMATION: 'SUBMIT_FOR_CONFIRMATION',
    CONFIRMED: 'CONFIRM', COOKING: 'START_COOKING', QUALITY_CHECK: 'COMPLETE_COOKING',
    PACKAGING: 'QUALITY_PASSED', READY: 'MARK_READY', DELIVERING: 'ASSIGN_COURIER',
    COMPLETED: fulfillmentType.value === 'PICKUP' ? 'CONFIRM_PICKUP' : 'COMPLETE_DELIVERY',
    CANCELLED: 'CANCEL', REJECTED: 'REJECT', REQUIRES_RESOLUTION: 'RAISE_ISSUE',
    PAYMENT_FAILED: 'PAYMENT_FAILED',
  };
  return actions[target] ?? 'CONFIRM';
}

async function verifyTransition(target: OrderStatus) {
  demoLoading.value = true;
  demoResult.value = '';
  try {
    const response = await api.post<{ allowed: boolean; isolated: boolean }>('/demo/state-transition', {
      status: activeStatus.value, action: actionForTarget(target), fulfillmentType: fulfillmentType.value,
      paymentStatus: paymentStatus.value,
    });
    demoResult.value = response.allowed && response.isolated ? 'Переход разрешён настоящим backend State.' : 'Переход отклонён.';
  } catch (error) {
    demoResult.value = `Переход отклонён backend: ${describeError(error)}`;
  } finally {
    demoLoading.value = false;
  }
}
</script>

<template>
  <div class="demo">
    <h1 class="fluid-h1">Демо паттернов проектирования</h1>
    <p class="demo__lead">
      14 паттернов GoF, задействованных в проекте. Ниже — где именно каждый применяется,
      а в конце — живая State-машина заказа.
    </p>

    <ul class="demo__grid">
      <li v-for="pattern in patterns" :key="pattern.name" class="demo__card panel-ink">
        <p class="demo__kind">{{ pattern.kind }}</p>
        <h2 class="demo__name">{{ pattern.name }}</h2>
        <p class="demo__where">{{ pattern.where }}</p>
        <p class="demo__summary">{{ pattern.summary }}</p>
      </li>
    </ul>

    <section class="demo__state panel-ink" aria-labelledby="state-title">
      <h2 id="state-title" class="fluid-h2">State: жизненный цикл заказа</h2>
      <p class="demo__state-hint">
        Нажмите на состояние, чтобы увидеть допустимые переходы. На бекенде эту же таблицу
        использует обработчик заказов: недопустимый переход возвращает INVALID_ORDER_TRANSITION.
      </p>

      <div class="demo__machine">
        <ul class="demo__statuses" role="listbox" aria-label="Состояния заказа" aria-activedescendant="demo-active">
          <li v-for="status in STATUS_ORDER" :key="status">
            <button
              type="button"
              class="demo__status"
              :class="{ 'demo__status--active': status === activeStatus }"
              :aria-pressed="status === activeStatus"
              @click="activeStatus = status"
            >
              {{ orderStatusLabels[status] ?? status }}
            </button>
          </li>
        </ul>

        <div class="demo__targets" aria-live="polite">
          <h3 class="demo__targets-title">
            Из «{{ orderStatusLabels[activeStatus] ?? activeStatus }}» можно перейти:
          </h3>
          <div class="demo__controls">
            <label for="demo-fulfillment">Способ получения</label>
            <select id="demo-fulfillment" v-model="fulfillmentType" class="input">
              <option value="PICKUP">Самовывоз</option>
              <option value="DELIVERY">Доставка</option>
            </select>
            <label for="demo-payment">Состояние оплаты</label>
            <select id="demo-payment" v-model="paymentStatus" class="input">
              <option value="UNPAID">Не оплачен</option>
              <option value="PENDING">Обрабатывается</option>
              <option value="PAID">Оплачен</option>
              <option value="REFUNDED">Возвращён</option>
            </select>
          </div>
          <ul v-if="allowedTargets.length > 0" class="demo__targets-list">
            <li v-for="target in allowedTargets" :key="target">
              <button type="button" class="demo__target-button" :disabled="demoLoading" @click="verifyTransition(target)">
                <StatusBadge :status="target" />
                <span class="visually-hidden">Проверить переход через backend</span>
              </button>
            </li>
          </ul>
          <p v-if="demoResult" role="status">{{ demoResult }}</p>
          <p v-else class="demo__terminal">Терминальное состояние — переходов нет.</p>
        </div>
      </div>
    </section>

    <section class="demo__state panel-ink" aria-labelledby="adapter-title">
      <h2 id="adapter-title" class="fluid-h2">Adapter: подключение Telegram</h2>
      <p>Изолированная демонстрация для администратора. В DEMO внешних вызовов нет, попытки сохраняются.</p>
      <button type="button" class="btn btn--primary" :disabled="adapterLoading" @click="runAdapterDemo">
        {{ adapterLoading ? 'Выполняем…' : 'Запустить Adapter DEMO' }}
      </button>
      <pre v-if="adapterResult" class="demo__adapter-result">{{ adapterResult }}</pre>
    </section>
  </div>
</template>

<style scoped>
.demo h1 {
  margin-top: 0.5rem;
}

.demo__lead {
  max-width: 64ch;
}

.demo__grid {
  list-style: none;
  margin: 1.5rem 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(17rem, 100%), 1fr));
  gap: 1.25rem;
}

.demo__card {
  background: var(--color-paper);
  padding: 1.25rem;
  min-inline-size: 0;
  display: grid;
  gap: 0.35rem;
  align-content: start;
  /* Длинные названия паттернов переносятся внутри карточки. */
  overflow-wrap: break-word;
}

.demo__kind {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-primary);
}

.demo__name {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.05rem;
  font-weight: 800;
}

.demo__where {
  margin: 0;
  font-weight: 700;
  font-size: 0.9rem;
}

.demo__summary {
  margin: 0;
  font-size: 0.88rem;
  opacity: 0.85;
}

.demo__state {
  margin-top: 2.5rem;
  padding: 1.5rem;
  background: var(--color-cream);
}

.demo__state-hint {
  max-width: 64ch;
}

.demo__machine {
  display: grid;
  grid-template-columns: minmax(12rem, 18rem) minmax(0, 1fr);
  gap: 1.5rem;
  margin-top: 1rem;
}

.demo__statuses {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
  align-content: start;
  max-height: 26rem;
  overflow: auto;
  min-inline-size: 0;
}

.demo__status {
  width: 100%;
  min-height: 44px;
  padding: 0.4rem 0.9rem;
  border: 3px solid var(--color-graphite);
  border-radius: 0.9rem;
  background: var(--color-paper);
  font: inherit;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
}

.demo__status--active {
  background: var(--color-golden);
  box-shadow: var(--shadow-sticker);
}

.demo__targets {
  background: var(--color-paper);
  border: 3px dashed var(--color-graphite);
  border-radius: 1rem;
  padding: 1.25rem;
  min-inline-size: 0;
}

.demo__targets-title {
  margin: 0 0 0.75rem;
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 800;
}

.demo__targets-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.demo__terminal {
  margin: 0;
  opacity: 0.75;
}

.demo__controls {
  display: grid;
  gap: 0.4rem;
  margin-bottom: 1rem;
}

.demo__target-button {
  border: 0;
  padding: 0;
  background: transparent;
  cursor: pointer;
}

.demo__target-button:focus-visible {
  outline: 3px solid var(--color-primary);
  outline-offset: 3px;
}

.demo__adapter-result {
  max-width: 100%;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 0.8rem;
}

@media (max-width: 44rem) {
  .demo__machine {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
