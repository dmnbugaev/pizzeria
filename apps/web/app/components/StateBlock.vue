<script setup lang="ts">
/**
 * Унифицированный блок состояний: loading / empty / error.
 */
withDefaults(
  defineProps<{
    status: 'loading' | 'empty' | 'error';
    title?: string;
    message?: string;
  }>(),
  { title: '', message: '' },
);

defineEmits<{ retry: [] }>();
</script>

<template>
  <div
    class="state-block panel-ink"
    :class="`state-block--${status}`"
    :role="status === 'error' ? 'alert' : 'status'"
    :aria-live="status === 'error' ? 'assertive' : 'polite'"
  >
    <span v-if="status === 'loading'" class="spinner" aria-hidden="true" />
    <MascotAki v-else-if="status === 'empty'" :size="96" mood="wink" />
    <svg v-else viewBox="0 0 48 48" width="56" height="56" aria-hidden="true" class="state-block__icon">
      <circle cx="24" cy="24" r="20" fill="#FFF4E6" stroke="#202027" stroke-width="3" />
      <line x1="24" y1="13" x2="24" y2="27" stroke="#E63946" stroke-width="4" stroke-linecap="round" />
      <circle cx="24" cy="34" r="2.6" fill="#E63946" />
    </svg>

    <p class="state-block__title">
      {{ title || (status === 'loading' ? 'Загружаем…' : status === 'empty' ? 'Здесь пока пусто' : 'Что-то пошло не так') }}
    </p>
    <p v-if="message" class="state-block__message">{{ message }}</p>
    <button v-if="status === 'error'" type="button" class="btn btn--ghost btn--sm" @click="$emit('retry')">
      Попробовать ещё раз
    </button>
    <slot />
  </div>
</template>

<style scoped>
.state-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 2.5rem 1.5rem;
  text-align: center;
}

.state-block__title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: 1.05rem;
}

.state-block__message {
  margin: 0;
  max-width: 42ch;
  color: var(--color-graphite);
  opacity: 0.8;
}

.spinner {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 5px solid var(--color-golden);
  border-top-color: var(--color-primary);
  animation: spin 0.9s linear infinite;
}

@media (prefers-reduced-motion: no-preference) {
  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }
}
</style>
