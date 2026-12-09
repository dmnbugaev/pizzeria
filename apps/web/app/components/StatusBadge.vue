<script setup lang="ts">
import { computed } from 'vue';
import { orderStatusLabels, paymentStatusLabels } from '@anime-pizza/contracts';
import type { OrderStatus, PaymentStatus } from '~/types/api';

const props = defineProps<{
  status: OrderStatus | PaymentStatus;
  kind?: 'order' | 'payment';
}>();

const label = computed(() => {
  if (props.kind === 'payment') {
    return paymentStatusLabels[props.status as PaymentStatus] ?? props.status;
  }
  return orderStatusLabels[props.status as OrderStatus] ?? props.status;
});

const tone = computed(() => {
  const s = props.status;
  if (s === 'COMPLETED' || s === 'READY' || s === 'PAID') return 'ok';
  if (s === 'CANCELLED' || s === 'REJECTED' || s === 'PAYMENT_FAILED' || s === 'FAILED') return 'bad';
  if (s === 'REQUIRES_RESOLUTION' || s === 'PENDING_CONFIRMATION' || s === 'PENDING_PAYMENT') return 'warn';
  return 'progress';
});
</script>

<template>
  <span class="status-badge" :class="`status-badge--${tone}`">{{ label }}</span>
</template>

<style scoped>
.status-badge {
  display: inline-block;
  padding: 0.2rem 0.65rem;
  border: 2px solid var(--color-graphite);
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  white-space: nowrap;
}

.status-badge--ok {
  background: #C8F7C5;
}

.status-badge--bad {
  background: #FFD6D6;
}

.status-badge--warn {
  background: var(--color-golden);
}

.status-badge--progress {
  background: #CDE7FF;
}
</style>
