import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { CartItemInput } from '@anime-pizza/contracts';
import type { Cart } from '~/types/api';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { useApi } from '~/composables/useApi';

/**
 * Корзина — только серверное состояние (persistent server cart).
 * Клиент не хранит локальных копий позиций между сессиями.
 */
export const useCartStore = defineStore('cart', () => {
  const cart = ref<Cart | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);

  const items = computed(() => cart.value?.items ?? []);
  const itemsCount = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0));
  const subtotal = computed(() => cart.value?.subtotal ?? null);
  const isEmpty = computed(() => items.value.length === 0);

  async function fetchCart(): Promise<void> {
    const api = useApi();
    loading.value = true;
    error.value = null;
    try {
      cart.value = await api.get<Cart>(endpoints.cart.root);
    } catch (err) {
      error.value = describeError(err);
      cart.value = null;
    } finally {
      loading.value = false;
    }
  }

  async function addItem(input: CartItemInput): Promise<void> {
    const api = useApi();
    cart.value = await api.post<Cart>(endpoints.cart.items, input);
  }

  async function updateItem(itemId: string, patch: { quantity?: number; configuration?: CartItemInput['configuration'] }): Promise<void> {
    const api = useApi();
    cart.value = await api.patch<Cart>(endpoints.cart.item(itemId), patch);
  }

  async function removeItem(itemId: string): Promise<void> {
    const api = useApi();
    cart.value = await api.del<Cart>(endpoints.cart.item(itemId));
  }

  async function clear(): Promise<void> {
    const api = useApi();
    await api.del(endpoints.cart.root);
    cart.value = null;
  }

  function $reset(): void {
    cart.value = null;
    loading.value = false;
    error.value = null;
  }

  return { cart, loading, error, items, itemsCount, subtotal, isEmpty, fetchCart, addItem, updateItem, removeItem, clear, $reset };
});
