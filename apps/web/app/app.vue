<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '~/stores/auth';
import { useCartStore } from '~/stores/cart';

const auth = useAuthStore();
const cart = useCartStore();
const { message: announceMessage } = useLiveAnnouncer();

// Видимый ненавязчивый toast дублирует aria-live анонс (тот же источник —
// useLiveAnnouncer, без параллельного состояния). Таймер управляет только
// видимостью; скринридер по-прежнему читает скрытый live-регион.
const toastVisible = ref(false);
let toastTimer: ReturnType<typeof setTimeout> | null = null;

watch(announceMessage, (text) => {
  if (!text) return;
  toastVisible.value = true;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastVisible.value = false;
    toastTimer = null;
  }, 4000);
});

// Восстановление сессии и корзины — только на клиенте, без блокировки SSR.
onMounted(async () => {
  await auth.restore();
  if (auth.isAuthenticated) {
    await cart.fetchCart();
  }
});

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<template>
  <div class="app-shell">
    <a href="#content" class="skip-link">Перейти к содержимому</a>
    <AppHeader />
    <main id="content" class="app-main" tabindex="-1">
      <NuxtPage />
    </main>
    <AppFooter />
    <div class="visually-hidden" aria-live="polite" role="status">{{ announceMessage }}</div>
    <Transition name="toast">
      <p v-if="toastVisible && announceMessage" class="app-toast" aria-hidden="true">{{ announceMessage }}</p>
    </Transition>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
}

.app-main {
  flex: 1;
  max-width: 72rem;
  width: 100%;
  margin-inline: auto;
  padding: 1.5rem 1rem 0;
}

.app-main:focus {
  outline: none;
}

.app-toast {
  position: fixed;
  inset-block-end: 1.25rem;
  inset-inline: 1rem;
  margin-inline: auto;
  inline-size: fit-content;
  max-inline-size: calc(100dvw - 2rem);
  margin-block: 0;
  padding: 0.75rem 1.25rem;
  border: 3px solid var(--color-graphite);
  border-radius: 999px;
  background: var(--color-graphite);
  color: var(--color-cream);
  box-shadow: var(--shadow-pop);
  font-weight: 700;
  text-align: center;
  z-index: 90;
  pointer-events: none;
}

.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 180ms ease,
    translate 180ms ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  translate: 0 0.5rem;
}
</style>
