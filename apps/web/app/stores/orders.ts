import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { OrderDetails, OrderSummary } from '~/types/api';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { useApi } from '~/composables/useApi';

export const useOrdersStore = defineStore('orders', () => {
  const orders = ref<OrderSummary[]>([]);
  const current = ref<OrderDetails | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);

  const activeOrders = computed(() =>
    orders.value.filter((o) => !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(o.status)),
  );

  async function fetchOrders(): Promise<void> {
    const api = useApi();
    loading.value = true;
    error.value = null;
    try {
      const result = await api.get<OrderSummary[] | { items: OrderSummary[] }>(endpoints.orders.root);
      orders.value = Array.isArray(result) ? result : result.items;
    } catch (err) {
      error.value = describeError(err);
    } finally {
      loading.value = false;
    }
  }

  async function fetchOrder(id: string): Promise<OrderDetails | null> {
    const api = useApi();
    loading.value = true;
    error.value = null;
    try {
      current.value = await api.get<OrderDetails>(endpoints.orders.order(id));
      return current.value;
    } catch (err) {
      error.value = describeError(err);
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function cancelOrder(id: string, version: number): Promise<void> {
    const api = useApi();
    await api.post(endpoints.orders.cancel(id), { reason: 'Отмена по запросу покупателя' });
    current.value = await api.get<OrderDetails>(endpoints.orders.order(id));
  }

  async function repeatOrder(id: string): Promise<void> {
    const api = useApi();
    await api.post(endpoints.orders.repeat(id));
    const cart = useCartStore();
    await cart.fetchCart();
  }

  function applyEvent(orderId: string, status: OrderDetails['status'], version: number, message?: string): void {
    if (current.value && current.value.id === orderId && version > current.value.version) {
      current.value = { ...current.value, status, version };
      if (message) {
        current.value.events = [
          ...current.value.events,
          {
            eventId: `local-${version}`,
            eventType: 'STATUS_CHANGED',
            status,
            orderVersion: version,
            occurredAt: new Date().toISOString(),
            message,
          },
        ];
      }
    }
    const summary = orders.value.find((o) => o.id === orderId);
    if (summary && version > summary.version) {
      summary.status = status;
      summary.version = version;
    }
  }

  return { orders, current, loading, error, activeOrders, fetchOrders, fetchOrder, cancelOrder, repeatOrder, applyEvent };
});
