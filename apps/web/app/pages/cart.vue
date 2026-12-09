<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useCartStore } from '~/stores/cart';
import { useAuthStore } from '~/stores/auth';
import { describeError } from '~/utils/api-error';
import { formatPrice } from '~/utils/format';
import type { CartItem } from '~/types/api';

useHead({ title: 'Корзина — Anime Pizza' });

const cart = useCartStore();
const auth = useAuthStore();
const { announce } = useLiveAnnouncer();

const loading = ref(true);
const error = ref('');
const pendingItemId = ref<string | null>(null);

const isEmpty = computed(() => cart.items.length === 0);

function configurationText(item: CartItem): string {
  const c = item.configuration;
  if (!c) return '';
  const parts = [c.sizeLabel, c.doughLabel];
  if (c.extras.length > 0) parts.push(`доп.: ${c.extras.map((e) => e.name).join(', ')}`);
  if (c.removals.length > 0) parts.push(`без: ${c.removals.map((r) => r.name).join(', ')}`);
  if (c.sauces.length > 0) parts.push(`соусы: ${c.sauces.map((s) => s.name).join(', ')}`);
  return parts.filter(Boolean).join(' · ');
}

async function load() {
  loading.value = true;
  await cart.fetchCart();
  error.value = cart.error ?? '';
  loading.value = false;
}

async function setQuantity(item: CartItem, quantity: number) {
  pendingItemId.value = item.id;
  try {
    await cart.updateItem(item.id, { quantity });
  } catch (e) {
    announce(describeError(e));
  } finally {
    pendingItemId.value = null;
  }
}

async function removeItem(item: CartItem) {
  pendingItemId.value = item.id;
  try {
    await cart.removeItem(item.id);
    announce(`«${item.productName}» удалена из корзины`);
  } catch (e) {
    announce(describeError(e));
  } finally {
    pendingItemId.value = null;
  }
}

onMounted(load);
</script>

<template>
  <div class="cart-page">
    <h1 class="fluid-h1">Корзина</h1>

    <StateBlock v-if="loading" status="loading" title="Заглядываем в корзину…" />
    <StateBlock v-else-if="error" status="error" :message="error" @retry="load" />

    <StateBlock v-else-if="isEmpty" status="empty" title="Корзина пуста" message="Аки уже подготовил печь — осталось выбрать пиццу.">
      <NuxtLink to="/catalog" class="btn btn--primary">Перейти в каталог</NuxtLink>
    </StateBlock>

    <div v-else class="cart-layout">
      <ul class="cart-list" aria-label="Позиции корзины">
        <li v-for="item in cart.items" :key="item.id" class="cart-item panel-ink">
          <PizzaArt :variant="item.imageVariant" :size="88" />
          <div class="cart-item__info">
            <h2 class="cart-item__name">{{ item.productName }}</h2>
            <p v-if="configurationText(item)" class="cart-item__config">{{ configurationText(item) }}</p>
            <p class="cart-item__unit">{{ formatPrice(item.unitPrice) }} / шт</p>
          </div>
          <div class="cart-item__controls">
            <QuantityStepper
              :model-value="item.quantity"
              :disabled="pendingItemId === item.id"
              :label="`Количество «${item.productName}»`"
              @update:model-value="setQuantity(item, $event)"
            />
            <strong class="cart-item__total">{{ formatPrice(item.lineTotal) }}</strong>
            <button
              type="button"
              class="cart-item__remove"
              :disabled="pendingItemId === item.id"
              :aria-label="`Удалить «${item.productName}» из корзины`"
              @click="removeItem(item)"
            >
              <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                <line x1="3" y1="3" x2="13" y2="13" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
                <line x1="13" y1="3" x2="3" y2="13" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </li>
      </ul>

      <aside class="cart-summary panel-ink" aria-labelledby="summary-title">
        <h2 id="summary-title" class="cart-summary__title">Итого</h2>
        <dl class="cart-summary__rows">
          <div>
            <dt>Позиций</dt>
            <dd>{{ cart.itemsCount }}</dd>
          </div>
          <div>
            <dt>Сумма</dt>
            <dd>{{ formatPrice(cart.subtotal ?? 0) }}</dd>
          </div>
        </dl>
        <p class="cart-summary__note">Скидка и доставка рассчитаются на следующем шаге.</p>
        <NuxtLink to="/checkout" class="btn btn--primary cart-summary__submit">Оформить заказ</NuxtLink>
        <NuxtLink v-if="!auth.isAuthenticated" to="/login" class="cart-summary__login">
          Войдите, чтобы заказ сохранился в истории
        </NuxtLink>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.cart-page h1 {
  margin-top: 0.5rem;
}

.cart-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 20rem);
  gap: 1.5rem;
  margin-top: 1.5rem;
  align-items: start;
}

.cart-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  min-inline-size: 0;
}

.cart-item {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1rem;
  background: var(--color-paper);
  flex-wrap: wrap;
  min-inline-size: 0;
}

.cart-item__info {
  flex: 1 1 12rem;
  min-width: 0;
}

.cart-item__name {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 800;
}

.cart-item__config {
  margin: 0.25rem 0 0;
  font-size: 0.85rem;
  opacity: 0.75;
}

.cart-item__unit {
  margin: 0.25rem 0 0;
  font-size: 0.85rem;
  opacity: 0.75;
}

.cart-item__controls {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  min-inline-size: 0;
}

.cart-item__total {
  font-family: var(--font-display);
  font-weight: 800;
  min-inline-size: 4.5rem;
  text-align: right;
  overflow-wrap: break-word;
}

.cart-item__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 48px;
  min-height: 48px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--color-primary);
  cursor: pointer;
}

.cart-item__remove:hover {
  background: #ffd6d6;
}

.cart-summary {
  background: var(--color-cream);
  padding: 1.5rem;
  position: sticky;
  top: 6rem;
}

.cart-summary__title {
  margin: 0 0 0.75rem;
  font-family: var(--font-display);
  font-weight: 800;
}

.cart-summary__rows {
  margin: 0;
  display: grid;
  gap: 0.4rem;
}

.cart-summary__rows > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.cart-summary__rows dt {
  opacity: 0.75;
}

.cart-summary__rows dd {
  margin: 0;
  font-weight: 800;
}

.cart-summary__note {
  font-size: 0.85rem;
  opacity: 0.75;
}

.cart-summary__submit {
  display: inline-flex;
  width: 100%;
  justify-content: center;
}

.cart-summary__login {
  display: block;
  margin-top: 0.75rem;
  text-align: center;
  font-size: 0.85rem;
}

@media (max-width: 50rem) {
  .cart-layout {
    grid-template-columns: 1fr;
  }

  .cart-summary {
    position: static;
  }
}
</style>
