<script setup lang="ts">
import { onScopeDispose, useTemplateRef, watch } from 'vue';

/**
 * Модальное окно на нативном <dialog>: showModal(), закрытие по Esc
 * и клику на backdrop, возврат фокуса — из коробки.
 */
const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
  }>(),
  {},
);

const emit = defineEmits<{ close: [] }>();

const dialogRef = useTemplateRef<HTMLDialogElement>('dialog');

watch(
  () => props.open,
  (open) => {
    const el = dialogRef.value;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  },
  { flush: 'post' },
);

onScopeDispose(() => {
  const el = dialogRef.value;
  if (el?.open) el.close();
});

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialogRef.value) emit('close');
}

function onCancel(event: Event) {
  event.preventDefault();
  emit('close');
}

function onClose() {
  if (props.open) emit('close');
}
</script>

<template>
  <dialog
    ref="dialog"
    class="app-dialog"
    :aria-label="title"
    @click="onBackdropClick"
    @cancel="onCancel"
    @close="onClose"
  >
    <div class="app-dialog__inner panel-ink">
      <header class="app-dialog__head">
        <h2 class="app-dialog__title">{{ title }}</h2>
        <button type="button" class="app-dialog__close" aria-label="Закрыть окно" @click="emit('close')">
          <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
            <line x1="3" y1="3" x2="13" y2="13" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
            <line x1="13" y1="3" x2="3" y2="13" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
          </svg>
        </button>
      </header>
      <div class="app-dialog__body">
        <slot />
      </div>
      <footer v-if="$slots.footer" class="app-dialog__foot">
        <slot name="footer" />
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.app-dialog {
  margin: auto;
  padding: 0;
  border: 0;
  background: transparent;
  max-width: min(92vw, 34rem);
  width: 100%;
}

.app-dialog::backdrop {
  background: rgb(32 32 39 / 0.55);
}

.app-dialog__inner {
  background: var(--color-paper);
  padding: 1.25rem 1.5rem;
}

.app-dialog__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.app-dialog__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.15rem;
  font-weight: 800;
}

.app-dialog__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 48px;
  min-height: 48px;
  border: 0;
  background: transparent;
  cursor: pointer;
  border-radius: 50%;
}

.app-dialog__close:hover {
  background: var(--color-cream);
}

.app-dialog__body {
  margin-top: 0.75rem;
}

.app-dialog__foot {
  margin-top: 1.25rem;
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  flex-wrap: wrap;
}
</style>
