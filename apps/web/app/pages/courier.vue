<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useApi } from '~/composables/useApi';
import { useAuthStore } from '~/stores/auth';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { formatPrice } from '~/utils/format';
import { orderStatusLabels, paymentStatusLabels } from '@anime-pizza/contracts';
import type { DeliveryAssignment, OrderStatus } from '~/types/api';

useHead({ title: 'Курьер — Anime Pizza' });

const api = useApi();
const auth = useAuthStore();
const { announce } = useLiveAnnouncer();

const assignments = ref<DeliveryAssignment[]>([]);
const loading = ref(true);
const error = ref('');
const pendingOrderId = ref<string | null>(null);
const collectingOrderId = ref<string | null>(null);

async function collectPayment(assignment: DeliveryAssignment) {
  collectingOrderId.value = assignment.orderId;
  try {
    await api.post(`/orders/${assignment.orderId}/collect-payment`, { idempotencyKey: crypto.randomUUID(), simulateFailure: false });
    announce('Оплата получена');
    await load();
  } catch (error) {
    announce(describeError(error));
  } finally {
    collectingOrderId.value = null;
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    assignments.value = await api.get<DeliveryAssignment[]>(endpoints.delivery.assigned);
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

async function transition(assignment: DeliveryAssignment, toStatus: OrderStatus) {
  pendingOrderId.value = assignment.orderId;
  try {
    await api.post(endpoints.delivery.transition(assignment.orderId), {
      toStatus,
      version: assignment.version,
    });
    announce(`Заказ ${assignment.number}: ${orderStatusLabels[toStatus] ?? toStatus}`);
    await load();
  } catch (e) {
    announce(describeError(e));
    await load();
  } finally {
    pendingOrderId.value = null;
  }
}

watch(
  () => auth.ready,
  (ready) => {
    if (ready && auth.role !== 'COURIER' && auth.role !== 'ADMIN') void navigateTo('/');
  },
  { immediate: true },
);

onMounted(load);
</script>

<template>
  <div class="courier">
    <div class="courier__head">
      <h1 class="fluid-h1">Мои доставки</h1>
      <button type="button" class="btn btn--ghost btn--sm" :disabled="loading" @click="load">Обновить</button>
    </div>

    <StateBlock v-if="loading" status="loading" title="Проверяем термобокс…" />
    <StateBlock v-else-if="error" status="error" :message="error" @retry="load" />
    <StateBlock v-else-if="assignments.length === 0" status="empty" title="Назначенных доставок нет" message="Как только заказ будет готов к выдаче — он появится здесь." />

    <ul v-else class="courier__list">
      <li v-for="assignment in assignments" :key="assignment.orderId" class="courier__card panel-ink">
        <header class="courier__card-head">
          <strong class="courier__number">{{ assignment.number }}</strong>
          <StatusBadge :status="assignment.status" />
        </header>
        <dl class="courier__details">
          <div>
            <dt>Адрес</dt>
            <dd>{{ assignment.address }}</dd>
          </div>
          <div>
            <dt>Получатель</dt>
            <dd>{{ assignment.customerName }}</dd>
          </div>
          <div>
            <dt>Телефон</dt>
            <dd><a :href="`tel:${assignment.phone}`">{{ assignment.phone }}</a></dd>
          </div>
          <div>
            <dt>Сумма и оплата</dt>
            <dd>{{ formatPrice(assignment.totalMinor) }} · {{ assignment.paymentMethod === 'ONLINE' ? 'Онлайн' : 'При получении' }} · {{ paymentStatusLabels[assignment.paymentStatus] }}</dd>
          </div>
          <div v-if="assignment.comment">
            <dt>Комментарий</dt>
            <dd>{{ assignment.comment }}</dd>
          </div>
        </dl>
        <button
          v-if="assignment.paymentMethod === 'ON_RECEIPT' && ['DEFERRED', 'FAILED'].includes(assignment.paymentStatus)"
          type="button"
          class="btn btn--primary"
          :disabled="collectingOrderId === assignment.orderId"
          @click="collectPayment(assignment)"
        >
          {{ collectingOrderId === assignment.orderId ? 'Подтверждаем…' : 'Подтвердить получение оплаты' }}
        </button>
        <div v-if="assignment.allowedTransitions.length > 0" class="courier__actions">
          <button
            v-for="status in assignment.allowedTransitions"
            :key="status"
            type="button"
            class="btn btn--primary"
            :disabled="pendingOrderId === assignment.orderId"
            @click="transition(assignment, status)"
          >
            {{ orderStatusLabels[status] ?? status }}
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.courier__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 0.5rem;
}

.courier__head h1 {
  margin: 0;
}

.courier__list {
  list-style: none;
  margin: 1.5rem 0 0;
  padding: 0;
  display: grid;
  gap: 1rem;
}

.courier__card {
  background: var(--color-paper);
  padding: 1.25rem;
  display: grid;
  gap: 0.75rem;
}

.courier__card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.courier__number {
  font-family: var(--font-display);
  font-size: 1.15rem;
  font-weight: 900;
}

.courier__details {
  margin: 0;
  display: grid;
  gap: 0.4rem;
}

.courier__details > div {
  display: grid;
  gap: 0.1rem;
}

.courier__details dt {
  font-size: 0.8rem;
  opacity: 0.7;
}

.courier__details dd {
  margin: 0;
  font-weight: 700;
}

.courier__actions {
  display: grid;
  gap: 0.5rem;
}

/* Крупные цели нажатия для работы на ходу */
.courier__actions .btn {
  min-height: 56px;
  font-size: 1.05rem;
}
</style>
