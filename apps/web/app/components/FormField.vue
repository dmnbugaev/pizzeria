<script setup lang="ts">
import { useId } from 'vue';

/**
 * Обёртка поля формы: label и подсказка над инпутом, ошибка под ним.
 * Слот по умолчанию — сам контрол; id пробрасывается через слот-props.
 */
const props = withDefaults(
  defineProps<{
    label: string;
    hint?: string;
    error?: string;
    required?: boolean;
  }>(),
  { hint: '', error: '', required: false },
);

const id = useId();
const hintId = `${id}-hint`;
const errorId = `${id}-error`;
</script>

<template>
  <div class="form-field" :data-error="error || undefined">
    <label class="form-field__label" :for="id">
      {{ label }}
      <span v-if="required" class="form-field__req" aria-hidden="true">*</span>
    </label>
    <p v-if="hint" :id="hintId" class="form-field__hint">{{ hint }}</p>
    <slot :id="id" :hint-id="hint ? hintId : undefined" :error-id="error ? errorId : undefined" />
    <p v-if="error" :id="errorId" class="error-msg" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.form-field__label {
  font-weight: 700;
}

.form-field__req {
  color: var(--color-primary);
}

.form-field__hint {
  margin: 0;
  font-size: 0.85rem;
  opacity: 0.75;
}
</style>
