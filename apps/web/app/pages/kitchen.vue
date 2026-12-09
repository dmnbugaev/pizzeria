<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useApi } from '~/composables/useApi';
import { useAuthStore } from '~/stores/auth';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { formatDateTime } from '~/utils/format';
import { orderStatusLabels } from '@anime-pizza/contracts';
import type { KitchenQueueEntry, OrderStatus } from '~/types/api';

useHead({ title: 'Экран кухни — Anime Pizza' });

const api = useApi();
const auth = useAuthStore();
const { announce } = useLiveAnnouncer();

const queue = ref<KitchenQueueEntry[]>([]);
const loading = ref(true);
const error = ref('');
const pendingOrderId = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    queue.value = await api.get<KitchenQueueEntry[]>(endpoints.kitchen.queue);
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

async function transition(entry: KitchenQueueEntry, toStatus: OrderStatus) {
  pendingOrderId.value = entry.orderId;
  try {
    await api.post(endpoints.kitchen.transition(entry.orderId), {
      toStatus,
      version: entry.version,
    });
    announce(`Заказ ${entry.number}: ${orderStatusLabels[toStatus] ?? toStatus}`);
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
    if (ready && auth.role !== 'KITCHEN' && auth.role !== 'ADMIN') void navigateTo('/');
  },
  { immediate: true },
);

onMounted(load);
</script>

<template>
  <div class="kitchen">
    <div class="kitchen__head">
      <h1 class="fluid-h1">Экран кухни</h1>
      <button type="button" class="btn btn--ghost btn--sm" :disabled="loading" @click="load">Обновить</button>
    </div>

    <StateBlock v-if="loading" status="loading" title="Смотрим на печи…" />
    <StateBlock v-else-if="error" status="error" :message="error" @retry="load" />
    <StateBlock v-else-if="queue.length === 0" status="empty" title="Очередь пуста" message="Все пиццы готовы — можно поливать фонтан соусом." />

    <ol v-else class="kitchen__queue">
      <li v-for="entry in queue" :key="entry.orderId" class="kitchen__card panel-ink">
        <header class="kitchen__card-head">
          <strong class="kitchen__number">{{ entry.number }}</strong>
          <StatusBadge :status="entry.status" />
        </header>
        <p class="kitchen__time">Принят: {{ formatDateTime(entry.createdAt) }}</p>
        <ul class="kitchen__items">
          <li v-for="(item, index) in entry.items" :key="index">
            {{ item.name }} × {{ item.quantity }}
            <em v-if="item.note" class="kitchen__note">{{ item.note }}</em>
          </li>
        </ul>
        <div v-if="entry.allowedTransitions.length > 0" class="kitchen__actions">
          <button
            v-for="status in entry.allowedTransitions"
            :key="status"
            type="button"
            class="btn btn--primary btn--sm"
            :disabled="pendingOrderId === entry.orderId"
            @click="transition(entry, status)"
          >
            {{ orderStatusLabels[status] ?? status }}
          </button>
        </div>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.kitchen__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 0.5rem;
}

.kitchen__head h1 {
  margin: 0;
}

.kitchen__queue {
  list-style: none;
  margin: 1.5rem 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
  gap: 1.25rem;
}

.kitchen__card {
  background: var(--color-paper);
  padding: 1.25rem;
  display: grid;
  gap: 0.6rem;
}

.kitchen__card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.kitchen__number {
  font-family: var(--font-display);
  font-size: 1.15rem;
  font-weight: 900;
}

.kitchen__time {
  margin: 0;
  font-size: 0.85rem;
  opacity: 0.7;
}

.kitchen__items {
  margin: 0;
  padding-left: 1.1rem;
  display: grid;
  gap: 0.25rem;
}

.kitchen__note {
  display: block;
  font-size: 0.8rem;
  opacity: 0.75;
}

.kitchen__actions {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
  margin-top: 0.25rem;
}
</style>
