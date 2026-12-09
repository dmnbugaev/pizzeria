<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { useCartStore } from '~/stores/cart';
import { useAuthStore } from '~/stores/auth';

/**
 * Шапка сайта. Адаптивная навигация без жёсткого брейкпоинта:
 * скрипт измеряет, помещается ли строка (логотип, действия, все ссылки),
 * и переключает класс is-wide + атрибут popover.
 * Без JS — всегда свёрнутое меню (popover).
 */

const cart = useCartStore();
const auth = useAuthStore();
const route = useRoute();

const headerRef = useTemplateRef<HTMLElement>('header');
const innerRef = useTemplateRef<HTMLElement>('inner');
const listRef = useTemplateRef<HTMLElement>('list');

const links = [
  { to: '/catalog', label: 'Каталог' },
  { to: '/#promo', label: 'Акции' },
  { to: '/#delivery', label: 'Доставка' },
  { to: '/processes', label: 'Процессы' },
  { to: '/demo', label: 'Демо' },
];

const accountLink = computed(() => (auth.isAuthenticated ? '/account' : '/login'));
const accountLabel = computed(() => (auth.isAuthenticated ? 'Аккаунт' : 'Войти'));

// aria-expanded кнопки меню синхронизируется с реальным состоянием popover.
const menuOpen = ref(false);

function onMenuToggle(event: Event) {
  menuOpen.value = (event as ToggleEvent).newState === 'open';
}

function isCurrent(to: string): boolean {
  const path = to.split('#')[0] ?? '';
  if (path === '/') return route.path === '/';
  return route.path === path || route.path.startsWith(`${path}/`);
}

let observer: ResizeObserver | null = null;
// 0 — чтобы первое измерение не отсекалось защитой «только при росте ширины».
let lastHeaderWidth = 0;

function measure() {
  const header = headerRef.value;
  const inner = innerRef.value;
  const list = listRef.value;
  if (!header || !inner || !list) return;

  const headerWidth = header.clientWidth;
  const isWide = header.classList.contains('is-wide');
  // В свёрнутом состоянии перемеряем только при увеличении ширины шапки,
  // чтобы не дёргать раскладку при каждом сжатии.
  if (!isWide && headerWidth <= lastHeaderWidth) {
    lastHeaderWidth = headerWidth;
    return;
  }
  lastHeaderWidth = headerWidth;

  const wasOpen = list.matches(':popover-open');

  header.classList.add('is-measuring');
  header.classList.add('is-wide');
  list.removeAttribute('popover');

  const fits = inner.scrollWidth <= inner.clientWidth + 1;

  if (fits) {
    list.removeAttribute('popover');
  } else {
    header.classList.remove('is-wide');
    list.setAttribute('popover', 'auto');
    // Снятие popover закрыло открытое меню — вернуть, если раскладка осталась свёрнутой.
    if (wasOpen && typeof list.showPopover === 'function') {
      try {
        list.showPopover();
      } catch {
        // popover уже мог быть открыт браузером
      }
    }
  }

  requestAnimationFrame(() => {
    header.classList.remove('is-measuring');
  });
}

onMounted(() => {
  const header = headerRef.value;
  const list = listRef.value;
  if (!header || !list) return;
  observer = new ResizeObserver(() => measure());
  observer.observe(header);
  observer.observe(list);
  measure();
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});
</script>

<template>
  <header ref="header" class="site-header">
    <div ref="inner" class="header-inner">
      <NuxtLink to="/" class="header-brand" aria-label="Anime Pizza — на главную">
        <AppLogo compact />
      </NuxtLink>

      <nav class="site-nav" aria-label="Основная">
        <button
          class="menu-button"
          type="button"
          popovertarget="site-menu"
          popovertargetaction="toggle"
          aria-controls="site-menu"
          :aria-expanded="menuOpen"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <line x1="4" y1="7" x2="20" y2="7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
            <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
            <line x1="4" y1="17" x2="20" y2="17" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
          </svg>
          <span>Меню</span>
          <!-- Компактный индикатор корзины: в свёрнутом виде ссылка «Корзина»
               живёт в popover и не видна без открытия меню. aria-hidden — текстовое
               значение озвучивается в ссылке «Корзина» внутри меню. -->
          <span v-if="cart.itemsCount > 0" class="menu-button__badge" aria-hidden="true">{{ cart.itemsCount }}</span>
        </button>

        <ul id="site-menu" ref="list" class="site-menu" popover="auto" @toggle="onMenuToggle">
          <li v-for="link in links" :key="link.to">
            <NuxtLink :to="link.to" :aria-current="isCurrent(link.to) ? 'page' : undefined">{{ link.label }}</NuxtLink>
          </li>
          <li>
            <NuxtLink :to="accountLink" :aria-current="isCurrent(accountLink) ? 'page' : undefined">
              {{ accountLabel }}
            </NuxtLink>
          </li>
          <li>
            <NuxtLink to="/cart" class="cart-link" :aria-current="isCurrent('/cart') ? 'page' : undefined">
              Корзина
              <span v-if="cart.itemsCount > 0" class="cart-badge" :aria-label="`в корзине ${cart.itemsCount} позиций`">
                {{ cart.itemsCount }}
              </span>
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: var(--color-cream);
  border-bottom: 3px solid var(--color-graphite);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  max-width: 72rem;
  margin-inline: auto;
  padding: 0.5rem 1rem;
}

/* Естественная ширина строки должна измеряться */
.header-inner > * {
  flex-shrink: 0;
  white-space: nowrap;
}

.header-brand {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
  color: inherit;
}

.site-nav {
  display: flex;
  align-items: center;
}

.menu-button {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 48px;
  padding: 0 0.9rem;
  border: 3px solid var(--color-graphite);
  border-radius: 999px;
  background: var(--color-paper);
  color: var(--color-graphite);
  font: inherit;
  font-weight: 800;
  cursor: pointer;
  anchor-name: --menu-button;
}

.menu-button:hover {
  background: var(--color-golden);
}

.menu-button__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.4rem;
  height: 1.4rem;
  padding: 0 0.3rem;
  border-radius: 999px;
  border: 2px solid var(--color-graphite);
  background: var(--color-primary);
  color: #fff;
  font-size: 0.72rem;
  font-weight: 800;
}

.site-menu {
  position: fixed;
  inset: auto;
  inset-block-start: anchor(--menu-button bottom);
  inset-inline-end: 1rem;
  inline-size: min(80dvw, 22rem);
  max-inline-size: calc(100dvw - 2rem);
  block-size: fit-content;
  max-block-size: calc(100dvh - 6rem);
  margin-block-start: 0.5rem;
  overflow: auto;
  list-style: none;
  padding: 0.5rem;
  border: 3px solid var(--color-graphite);
  border-radius: 1.25rem;
  background: var(--color-paper);
  box-shadow: var(--shadow-pop);
}

/* Фолбэк без anchor(): под шапкой справа */
@supports not (inset-block-start: anchor(--menu-button bottom)) {
  .site-menu {
    inset-block-start: 4.5rem;
  }
}

.site-menu a {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.65rem 0.9rem;
  border-radius: 0.75rem;
  color: inherit;
  text-decoration: none;
  font-weight: 700;
  min-height: 48px;
}

.site-menu a:hover {
  background: var(--color-cream);
}

.site-menu a[aria-current='page'] {
  background: var(--color-golden);
  box-shadow: inset 0 0 0 2px var(--color-graphite);
}

.cart-link {
  position: relative;
}

.cart-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.5rem;
  height: 1.5rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  border: 2px solid var(--color-graphite);
  background: var(--color-primary);
  color: #fff;
  font-size: 0.75rem;
  font-weight: 800;
}

/* Широкая раскладка: inline-навигация */
.site-header.is-wide .menu-button {
  display: none;
}

.site-header.is-wide .site-menu {
  position: static;
  display: flex;
  align-items: center;
  gap: 0.15rem;
  inline-size: auto;
  max-inline-size: none;
  block-size: auto;
  max-block-size: none;
  overflow: visible;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.site-header.is-wide .site-menu::backdrop {
  display: none;
}

.site-header.is-wide .site-menu a {
  min-height: 44px;
  padding: 0.4rem 0.7rem;
}

/* Без анимаций во время измерения */
.is-measuring :deep(*) {
  transition: none !important;
}
</style>
