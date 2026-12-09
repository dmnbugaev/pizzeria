<script lang="ts">
import type { FulfillmentMethod, Money, OrderStatus, PaymentMethod, PaymentStatus } from '~/types/api';

/**
 * Локальные типы раздела «Заказы» — по фактическому контракту backend
 * (apps/api/src/modules/admin/admin-orders.controller.ts, OrdersService.mapOrder).
 * Общие app/types и app/utils/endpoints не изменяются.
 */
export interface AdminOrderRow {
  id: string;
  number: string;
  status: OrderStatus;
  version: number;
  fulfillmentMethod: FulfillmentMethod;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  payment: { status: PaymentStatus } | null;
  total: Money;
  itemsCount: number;
  createdAt: string;
  customerName: string;
  address: string | null;
}

export interface AdminOrdersPage {
  items: AdminOrderRow[];
  total: number;
  page: number;
  limit: number;
}

export interface CourierEntry {
  isActive?: boolean;
  user: { id: string; firstName: string | null; lastName: string | null; isActive: boolean };
}

export type AdminOrderActionKind = 'confirm' | 'reject' | 'resolve' | 'assign-courier' | 'confirm-pickup' | 'collect-payment' | 'refund';

export interface AdminOrderAction {
  kind: AdminOrderActionKind;
  label: string;
}

/** Эффективный статус оплаты: сырой payment.status важнее производного поля. */
export function effectivePaymentStatus(order: Pick<AdminOrderRow, 'payment' | 'paymentStatus'>): PaymentStatus {
  return order.payment?.status ?? order.paymentStatus;
}

/**
 * Разрешённые действия администратора по текущему статусу заказа.
 * Кнопки вне этого списка не рендерятся вовсе (неактивных кнопок нет).
 */
export function getAdminOrderActions(order: AdminOrderRow): AdminOrderAction[] {
  const actions: AdminOrderAction[] = [];
  switch (order.status) {
    case 'PENDING_CONFIRMATION':
      actions.push({ kind: 'confirm', label: 'Подтвердить' }, { kind: 'reject', label: 'Отклонить' });
      break;
    case 'REQUIRES_RESOLUTION':
      actions.push({ kind: 'resolve', label: 'Проблема решена' });
      break;
    case 'READY':
      if (order.fulfillmentMethod === 'DELIVERY') {
        actions.push({ kind: 'assign-courier', label: 'Назначить курьера' });
      } else {
        const paymentStatus = effectivePaymentStatus(order);
        if (paymentStatus === 'PAID') {
          actions.push({ kind: 'confirm-pickup', label: 'Подтвердить выдачу' });
        } else if (order.paymentMethod === 'ON_RECEIPT' && (paymentStatus === 'DEFERRED' || paymentStatus === 'FAILED')) {
          // Самовывоз с оплатой при получении: сначала принимаем оплату,
          // затем станет доступна «Подтвердить выдачу» (ветка PAID выше).
          actions.push({ kind: 'collect-payment', label: 'Подтвердить получение оплаты' });
        }
      }
      break;
    case 'CANCELLED':
    case 'REJECTED': {
      const paymentStatus = effectivePaymentStatus(order);
      if (paymentStatus === 'REFUND_PENDING' || paymentStatus === 'REFUND_FAILED') {
        actions.push({ kind: 'refund', label: 'Оформить возврат' });
      }
      break;
    }
    default:
      break;
  }
  return actions;
}
</script>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useApi } from '~/composables/useApi';
import { useAuthStore } from '~/stores/auth';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { formatDateTime, formatPrice } from '~/utils/format';
import { orderStatusLabels, paymentStatusLabels } from '@anime-pizza/contracts';
import type { AdminDashboard } from '~/types/api';

useHead({ title: 'Админ-панель — Anime Pizza' });

const api = useApi();
const auth = useAuthStore();
const { announce } = useLiveAnnouncer();

// ---------- Дашборд ----------
const dashboard = ref<AdminDashboard | null>(null);
const loading = ref(true);
const error = ref('');

// ---------- Read-only разделы ----------
const sections = [
  { id: 'catalog', label: 'Каталог (сырьё)', endpoint: endpoints.admin.catalog },
  { id: 'ingredients', label: 'Ингредиенты', endpoint: endpoints.admin.ingredients },
  { id: 'couriers', label: 'Курьеры', endpoint: endpoints.admin.couriers },
  { id: 'resources', label: 'Ресурсы', endpoint: endpoints.admin.resources },
  { id: 'payments', label: 'Платежи', endpoint: endpoints.admin.payments },
] as const;

type SectionId = (typeof sections)[number]['id'];

const activeSection = ref<SectionId | 'dashboard' | 'orders'>('dashboard');
const sectionData = ref<Record<string, unknown>[] | null>(null);
const sectionLoading = ref(false);
const sectionError = ref('');

/** Разделы могут отвечать массивом, объектом {items: []} или одиночным объектом. */
function extractRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: Record<string, unknown>[] }).items;
  }
  if (data && typeof data === 'object') return [data as Record<string, unknown>];
  return [];
}

async function loadDashboard() {
  loading.value = true;
  error.value = '';
  try {
    dashboard.value = await api.get<AdminDashboard>(endpoints.admin.dashboard);
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

async function loadSection(id: SectionId) {
  const section = sections.find((s) => s.id === id);
  if (!section) return;
  sectionLoading.value = true;
  sectionError.value = '';
  sectionData.value = null;
  try {
    sectionData.value = extractRows(await api.get<unknown>(section.endpoint));
  } catch (e) {
    sectionError.value = describeError(e);
  } finally {
    sectionLoading.value = false;
  }
}

function columnsOf(rows: Record<string, unknown>[]): string[] {
  const keys = new Set<string>();
  for (const row of rows.slice(0, 20)) {
    for (const key of Object.keys(row)) keys.add(key);
  }
  return [...keys];
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

// ---------- Заказы ----------
const ordersPage = ref<AdminOrdersPage | null>(null);
const ordersLoading = ref(false);
const ordersError = ref('');

async function loadOrders() {
  ordersLoading.value = true;
  ordersError.value = '';
  try {
    ordersPage.value = await api.get<AdminOrdersPage>(endpoints.admin.orders);
  } catch (e) {
    ordersError.value = describeError(e);
    ordersPage.value = null;
  } finally {
    ordersLoading.value = false;
  }
}

function selectSection(id: SectionId | 'dashboard' | 'orders') {
  activeSection.value = id;
  if (id === 'dashboard') void loadDashboard();
  else if (id === 'orders') void loadOrders();
  else void loadSection(id);
}

// ---------- Диалог действий ----------
interface PendingAction {
  action: AdminOrderAction;
  order: AdminOrderRow;
}

const pending = ref<PendingAction | null>(null);
const actionForm = reactive({ reason: '', courierId: '' });
const actionLoading = ref(false);
const actionError = ref('');
// Ключ идемпотентности возврата генерируется при открытии диалога и живёт между ретраями.
let refundIdempotencyKey = '';
// Ключ идемпотентности приёма оплаты: стабилен между ретраями в том же диалоге.
let collectPaymentIdempotencyKey = '';

const NEEDS_REASON: AdminOrderActionKind[] = ['reject', 'resolve', 'refund'];

const actionTitle = computed(() => {
  if (!pending.value) return '';
  const { action, order } = pending.value;
  return `${action.label}: заказ ${order.number}`;
});

const needsReason = computed(() => pending.value !== null && NEEDS_REASON.includes(pending.value.action.kind));

const actionValid = computed(() => {
  if (!pending.value) return false;
  if (needsReason.value && actionForm.reason.trim().length < 3) return false;
  if (pending.value.action.kind === 'assign-courier' && actionForm.courierId === '') return false;
  return true;
});

// ---------- Курьеры (для назначения) ----------
const couriers = ref<CourierEntry[]>([]);
const couriersLoading = ref(false);
const couriersError = ref('');

const activeCouriers = computed(() =>
  couriers.value.filter((courier) => courier.user.isActive && courier.isActive !== false),
);

function courierName(courier: CourierEntry): string {
  const name = [courier.user.firstName, courier.user.lastName].filter(Boolean).join(' ').trim();
  return name || courier.user.id;
}

async function loadCouriers() {
  couriersLoading.value = true;
  couriersError.value = '';
  try {
    couriers.value = await api.get<CourierEntry[]>('/admin-management/logistics/couriers');
  } catch (e) {
    couriersError.value = describeError(e);
    couriers.value = [];
  } finally {
    couriersLoading.value = false;
  }
}

function openAction(order: AdminOrderRow, action: AdminOrderAction) {
  pending.value = { action, order };
  actionForm.reason = '';
  actionForm.courierId = '';
  actionError.value = '';
  if (action.kind === 'refund') refundIdempotencyKey = crypto.randomUUID();
  if (action.kind === 'collect-payment') collectPaymentIdempotencyKey = crypto.randomUUID();
  if (action.kind === 'assign-courier') void loadCouriers();
}

function closeAction() {
  if (actionLoading.value) return;
  pending.value = null;
}

async function submitAction() {
  const current = pending.value;
  if (!current || actionLoading.value || !actionValid.value) return;
  const { action, order } = current;
  actionLoading.value = true;
  actionError.value = '';
  try {
    switch (action.kind) {
      case 'confirm':
        await api.post(`/admin/orders/${order.id}/confirm`, { expectedVersion: order.version });
        break;
      case 'reject':
        await api.post(`/admin/orders/${order.id}/reject`, {
          expectedVersion: order.version,
          reason: actionForm.reason.trim(),
        });
        break;
      case 'resolve':
        await api.post(`/admin/orders/${order.id}/resolve-problem`, {
          expectedVersion: order.version,
          reason: actionForm.reason.trim(),
        });
        break;
      case 'assign-courier':
        await api.post(`/admin/orders/${order.id}/assign-courier`, {
          expectedVersion: order.version,
          courierId: actionForm.courierId,
        });
        break;
      case 'confirm-pickup':
        await api.post(`/admin/orders/${order.id}/confirm-pickup`, { expectedVersion: order.version });
        break;
      case 'collect-payment':
        await api.post(`/orders/${order.id}/collect-payment`, {
          idempotencyKey: collectPaymentIdempotencyKey,
        });
        break;
      case 'refund':
        await api.post(`/admin/orders/${order.id}/refund`, {
          reason: actionForm.reason.trim(),
          idempotencyKey: refundIdempotencyKey,
        });
        break;
    }
    pending.value = null;
    announce(`${action.label}: заказ ${order.number} — выполнено`);
    await loadOrders();
  } catch (e) {
    actionError.value = describeError(e);
    // Версия заказа могла устареть — подтягиваем актуальный список.
    await loadOrders();
  } finally {
    actionLoading.value = false;
  }
}

watch(
  () => auth.ready,
  (ready) => {
    if (ready && auth.role !== 'ADMIN') void navigateTo('/');
    if (ready && auth.role === 'ADMIN') void loadDashboard();
  },
  { immediate: true },
);

onMounted(() => {
  if (auth.ready && auth.role === 'ADMIN') void loadDashboard();
});
</script>

<template>
  <div v-if="auth.role === 'ADMIN'" class="admin">
    <h1 class="fluid-h1">Админ-панель</h1>

    <div class="admin__tabs" role="tablist" aria-label="Разделы админки">
      <button
        type="button"
        role="tab"
        class="chip-btn"
        :aria-selected="activeSection === 'dashboard'"
        @click="selectSection('dashboard')"
      >
        Дашборд
      </button>
      <button
        type="button"
        role="tab"
        class="chip-btn"
        :aria-selected="activeSection === 'orders'"
        @click="selectSection('orders')"
      >
        Заказы
      </button>
      <button
        v-for="section in sections"
        :key="section.id"
        type="button"
        role="tab"
        class="chip-btn"
        :aria-selected="activeSection === section.id"
        @click="selectSection(section.id)"
      >
        {{ section.label }}
      </button>
    </div>

    <!-- Дашборд -->
    <section v-if="activeSection === 'dashboard'" aria-labelledby="dashboard-title">
      <h2 id="dashboard-title" class="visually-hidden">Дашборд</h2>
      <StateBlock v-if="loading" status="loading" title="Считаем метрики…" />
      <StateBlock v-else-if="error" status="error" :message="error" @retry="loadDashboard" />
      <template v-else-if="dashboard">
        <ul class="admin__metrics">
          <li class="panel-ink admin__metric">
            <span class="admin__metric-value">{{ dashboard.ordersToday }}</span>
            <span class="admin__metric-label">заказов сегодня</span>
          </li>
          <li class="panel-ink admin__metric">
            <span class="admin__metric-value">{{ formatPrice(dashboard.revenueToday) }}</span>
            <span class="admin__metric-label">выручка сегодня</span>
          </li>
          <li class="panel-ink admin__metric">
            <span class="admin__metric-value">{{ dashboard.activeOrders }}</span>
            <span class="admin__metric-label">активных заказов</span>
          </li>
          <li class="panel-ink admin__metric">
            <span class="admin__metric-value">{{ formatPrice(dashboard.averageCheck) }}</span>
            <span class="admin__metric-label">средний чек</span>
          </li>
        </ul>

        <div v-if="dashboard.ordersByStatus.length > 0" class="table-wrapper" tabindex="0" role="region" aria-label="Заказы по статусам">
          <table>
            <thead>
              <tr>
                <th scope="col">Статус</th>
                <th scope="col">Заказов</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in dashboard.ordersByStatus" :key="row.status">
                <td data-label="Статус">{{ orderStatusLabels[row.status] ?? row.status }}</td>
                <td data-label="Заказов">{{ row.count }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <!-- Заказы -->
    <section v-else-if="activeSection === 'orders'" aria-labelledby="orders-title">
      <div class="admin__orders-head">
        <h2 id="orders-title" class="fluid-h2">Заказы</h2>
        <button type="button" class="btn btn--ghost btn--sm" :disabled="ordersLoading" @click="loadOrders">
          Обновить
        </button>
      </div>

      <StateBlock v-if="ordersLoading && !ordersPage" status="loading" title="Загружаем заказы…" />
      <StateBlock v-else-if="ordersError" status="error" :message="ordersError" @retry="loadOrders" />
      <StateBlock v-else-if="!ordersPage || ordersPage.items.length === 0" status="empty" title="Заказов нет" />

      <template v-else>
        <p class="admin__orders-count" aria-live="polite">
          Показано {{ ordersPage.items.length }} из {{ ordersPage.total }}
        </p>
        <div class="table-wrapper" tabindex="0" role="region" aria-label="Управление заказами">
          <table>
            <thead>
              <tr>
                <th scope="col">Номер</th>
                <th scope="col">Дата</th>
                <th scope="col">Статус</th>
                <th scope="col">Получение</th>
                <th scope="col">Оплата</th>
                <th scope="col">Сумма</th>
                <th scope="col">Версия</th>
                <th scope="col">Действия</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="order in ordersPage.items" :key="order.id">
                <td data-label="Номер" class="admin__order-number">{{ order.number }}</td>
                <td data-label="Дата">{{ formatDateTime(order.createdAt) }}</td>
                <td data-label="Статус"><StatusBadge :status="order.status" /></td>
                <td data-label="Получение">{{ order.fulfillmentMethod === 'DELIVERY' ? 'Доставка' : 'Самовывоз' }}</td>
                <td data-label="Оплата">
                  <StatusBadge :status="effectivePaymentStatus(order)" kind="payment" />
                </td>
                <td data-label="Сумма">{{ formatPrice(order.total) }}</td>
                <td data-label="Версия">{{ order.version }}</td>
                <td data-label="Действия">
                  <div v-if="getAdminOrderActions(order).length > 0" class="admin__order-actions">
                    <button
                      v-for="action in getAdminOrderActions(order)"
                      :key="action.kind"
                      type="button"
                      class="btn btn--sm"
                      :class="action.kind === 'reject' || action.kind === 'refund' ? 'btn--ghost' : 'btn--primary'"
                      @click="openAction(order, action)"
                    >
                      {{ action.label }}
                    </button>
                  </div>
                  <span v-else class="admin__no-actions">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <!-- Read-only разделы -->
    <section v-else aria-labelledby="section-title">
      <h2 id="section-title" class="visually-hidden">{{ sections.find((s) => s.id === activeSection)?.label }}</h2>
      <StateBlock v-if="sectionLoading" status="loading" />
      <StateBlock v-else-if="sectionError" status="error" :message="sectionError" @retry="loadSection(activeSection as SectionId)" />
      <StateBlock v-else-if="!sectionData || sectionData.length === 0" status="empty" title="Данных нет" />
      <div v-else class="table-wrapper" tabindex="0" role="region" :aria-label="sections.find((s) => s.id === activeSection)?.label">
        <table>
          <thead>
            <tr>
              <th v-for="column in columnsOf(sectionData)" :key="column" scope="col">{{ column }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in sectionData" :key="index">
              <td v-for="column in columnsOf(sectionData)" :key="column" :data-label="column">{{ cellText(row[column]) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Диалог действия с заказом -->
    <AppDialog :open="pending !== null" :title="actionTitle" @close="closeAction">
      <template v-if="pending">
        <p v-if="pending.action.kind === 'confirm'" class="dialog-text">
          Заказ будет подтверждён и передан на кухню.
        </p>
        <p v-else-if="pending.action.kind === 'confirm-pickup'" class="dialog-text">
          Подтвердите, что заказ выдан покупателю. Оплата получена онлайн.
        </p>
        <p v-else-if="pending.action.kind === 'collect-payment'" class="dialog-text">
          Покупатель оплатил заказ при получении. Операция идемпотентна: повторная отправка с тем же ключом не создаст дубль.
          После подтверждения станет доступна выдача заказа.
        </p>
        <p v-else-if="pending.action.kind === 'assign-courier'" class="dialog-text">
          Выберите активного курьера — заказ перейдёт в доставку.
        </p>
        <p v-else-if="pending.action.kind === 'refund'" class="dialog-text">
          Возврат средств по оплаченному заказу. Операция идемпотентна: повторная отправка с тем же ключом не создаст дубль.
        </p>

        <form class="dialog-form" @submit.prevent="submitAction">
          <div v-if="needsReason" class="field">
            <label :for="'action-reason'">Причина</label>
            <p id="action-reason-hint" class="field__hint">Минимум 3 символа — попадёт в историю заказа.</p>
            <textarea
              id="action-reason"
              v-model="actionForm.reason"
              class="input"
              rows="3"
              minlength="3"
              maxlength="500"
              required
              aria-describedby="action-reason-hint"
            />
          </div>

          <div v-if="pending.action.kind === 'assign-courier'" class="field">
            <label for="action-courier">Курьер</label>
            <p v-if="couriersLoading" class="field__hint" role="status">Загружаем курьеров…</p>
            <p v-else-if="couriersError" class="error-msg" role="alert">
              {{ couriersError }}
              <button type="button" class="btn btn--ghost btn--sm" @click="loadCouriers">Повторить</button>
            </p>
            <template v-else>
              <select id="action-courier" v-model="actionForm.courierId" class="input" required>
                <option value="" disabled>Выберите курьера</option>
                <option v-for="courier in activeCouriers" :key="courier.user.id" :value="courier.user.id">
                  {{ courierName(courier) }}
                </option>
              </select>
              <p v-if="activeCouriers.length === 0" class="field__hint">Активных курьеров сейчас нет.</p>
            </template>
          </div>

          <p v-if="actionError" class="error-msg" role="alert">{{ actionError }}</p>
        </form>
      </template>

      <template #footer>
        <button type="button" class="btn btn--ghost btn--sm" :disabled="actionLoading" @click="closeAction">
          Отмена
        </button>
        <button
          type="button"
          class="btn btn--primary btn--sm"
          :disabled="actionLoading || !actionValid"
          @click="submitAction"
        >
          {{ actionLoading ? 'Выполняем…' : pending?.action.label }}
        </button>
      </template>
    </AppDialog>
  </div>

  <StateBlock v-else status="loading" title="Проверяем права доступа…" />
</template>

<style scoped>
.admin h1 {
  margin-top: 0.5rem;
}

.admin__tabs {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-top: 1rem;
}

.chip-btn {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 1rem;
  border: 3px solid var(--color-graphite);
  border-radius: 999px;
  background: var(--color-paper);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.chip-btn[aria-selected='true'] {
  background: var(--color-golden);
}

.admin__metrics {
  list-style: none;
  margin: 1.5rem 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: 1rem;
}

.admin__metric {
  background: var(--color-cream);
  padding: 1.25rem;
  display: grid;
  gap: 0.25rem;
}

.admin__metric-value {
  font-family: var(--font-display);
  font-size: 1.4rem;
  font-weight: 900;
}

.admin__metric-label {
  font-size: 0.85rem;
  opacity: 0.75;
}

.admin__orders-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1.5rem;
}

.admin__orders-head h2 {
  margin: 0;
}

.admin__orders-count {
  margin: 0.5rem 0;
  font-size: 0.9rem;
  opacity: 0.75;
}

.admin__order-number {
  font-weight: 800;
}

.admin__order-actions {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.admin__no-actions {
  opacity: 0.5;
}

.dialog-text {
  margin: 0 0 0.75rem;
}

.dialog-form {
  display: grid;
  gap: 1rem;
}

.field {
  display: grid;
  gap: 0.35rem;
}

.field label {
  font-weight: 700;
}

.field__hint {
  margin: 0;
  font-size: 0.85rem;
  opacity: 0.75;
}
</style>
