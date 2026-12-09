<script setup lang="ts">
import { computed } from 'vue';
import type { Money } from '~/types/api';
import { formatPrice } from '~/utils/format';

const props = defineProps<{
  price: Money;
  prefix?: string;
}>();

const text = computed(() => `${props.prefix ?? ''}${formatPrice(props.price)}`);
</script>

<template>
  <span class="price-tag">{{ text }}</span>
</template>

<style scoped>
.price-tag {
  font-family: var(--font-display);
  font-weight: 800;
  white-space: nowrap;
}
</style>
