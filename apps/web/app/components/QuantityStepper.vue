<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    modelValue: number;
    min?: number;
    max?: number;
    disabled?: boolean;
    label?: string;
  }>(),
  { min: 1, max: 20, disabled: false, label: 'Количество' },
);

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

function set(value: number) {
  const next = Math.min(props.max, Math.max(props.min, value));
  if (next !== props.modelValue) emit('update:modelValue', next);
}
</script>

<template>
  <div class="stepper" role="group" :aria-label="label">
    <button
      type="button"
      class="stepper__btn"
      :disabled="disabled || modelValue <= min"
      :aria-label="`${label}: уменьшить`"
      @click="set(modelValue - 1)"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <line x1="3" y1="8" x2="13" y2="8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
      </svg>
    </button>
    <output class="stepper__value" aria-live="polite">{{ modelValue }}</output>
    <button
      type="button"
      class="stepper__btn"
      :disabled="disabled || modelValue >= max"
      :aria-label="`${label}: увеличить`"
      @click="set(modelValue + 1)"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <line x1="8" y1="3" x2="8" y2="13" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
        <line x1="3" y1="8" x2="13" y2="8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.stepper {
  display: inline-flex;
  align-items: center;
  border: 3px solid var(--color-graphite);
  border-radius: 999px;
  background: var(--color-paper);
  overflow: hidden;
}

.stepper__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 48px;
  min-height: 48px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-graphite);
  cursor: pointer;
}

.stepper__btn:hover:not(:disabled) {
  background: var(--color-golden);
}

.stepper__btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.stepper__value {
  min-width: 2.25rem;
  text-align: center;
  font-family: var(--font-display);
  font-weight: 800;
  font-size: 1.05rem;
}
</style>
