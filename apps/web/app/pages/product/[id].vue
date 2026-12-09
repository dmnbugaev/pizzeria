<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useApi } from '~/composables/useApi';
import { useCartStore } from '~/stores/cart';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { formatPrice } from '~/utils/format';
import type { PriceRecalculation, Product } from '~/types/api';

const route = useRoute();
const api = useApi();
const cart = useCartStore();
const { announce } = useLiveAnnouncer();

const productId = String(route.params.id);

const product = ref<Product | null>(null);
const loading = ref(true);
const error = ref('');

const selection = reactive({
  sizeId: '',
  doughId: '',
  extras: [] as string[],
  removals: [] as string[],
  sauces: [] as string[],
  quantity: 1,
});

const price = ref<PriceRecalculation | null>(null);
const priceLoading = ref(false);
const priceError = ref('');
const adding = ref(false);

let priceTimer: ReturnType<typeof setTimeout> | null = null;
let priceSeq = 0;

const totalPrice = computed(() => {
  if (!price.value) return null;
  return price.value.unitPrice.amountMinor * selection.quantity;
});

const selectedVariant = computed(() => product.value?.variants.find((v) => v.sizeId === selection.sizeId) ?? null);

const coefficientFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

/**
 * Явная формула «база × коэффициент размера = база с учётом размера».
 * Backend в breakdown отдаёт полную базовую цену, а коэффициент размера
 * применяет неявно — без формулы итог выглядит нестыкующимся со строкой.
 */
const sizeFormula = computed(() => {
  const current = product.value;
  const variant = selectedVariant.value;
  if (!current || !variant) return null;
  const withSizeMinor = Math.round(current.basePrice.amountMinor * variant.coefficient);
  const formatted = formatPrice({ amountMinor: withSizeMinor, currency: current.basePrice.currency });
  return `${formatPrice(current.basePrice)} × ${coefficientFormatter.format(variant.coefficient)} = ${formatted}`;
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const data = await api.get<Product>(endpoints.menu.product(productId));
    product.value = data;
    selection.sizeId = data.variants[0]?.sizeId ?? '';
    selection.doughId = data.doughOptions[0]?.id ?? '';
    selection.removals = [];
    selection.extras = [];
    selection.sauces = [];
    recalcPrice();
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

async function recalcPrice() {
  if (!product.value) return;
  if (priceTimer) clearTimeout(priceTimer);
  priceTimer = setTimeout(async () => {
    const seq = ++priceSeq;
    priceLoading.value = true;
    priceError.value = '';
    try {
      const result = await api.post<PriceRecalculation>(endpoints.menu.productPrice(productId), {
        sizeId: selection.sizeId,
        doughId: selection.doughId,
        extraIngredientIds: selection.extras,
        removedIngredientIds: selection.removals,
        sauceIds: selection.sauces,
      });
      if (seq === priceSeq) price.value = result;
    } catch (e) {
      if (seq === priceSeq) priceError.value = describeError(e);
    } finally {
      if (seq === priceSeq) priceLoading.value = false;
    }
  }, 300);
}

async function addToCart() {
  if (!product.value) return;
  adding.value = true;
  try {
    await cart.addItem({
      productId: product.value.id,
      quantity: selection.quantity,
      configuration: {
        sizeId: selection.sizeId,
        doughId: selection.doughId,
        extraIngredientIds: selection.extras,
        removedIngredientIds: selection.removals,
        sauceIds: selection.sauces,
      },
    });
    announce(`«${product.value.name}» добавлена в корзину`);
  } catch (e) {
    announce(describeError(e));
  } finally {
    adding.value = false;
  }
}

watch(
  () => [selection.sizeId, selection.doughId, selection.extras, selection.removals, selection.sauces],
  () => recalcPrice(),
  { deep: true },
);

onMounted(load);
onBeforeUnmount(() => {
  if (priceTimer) clearTimeout(priceTimer);
});

useHead(() => ({
  title: product.value ? `${product.value.name} — Anime Pizza` : 'Пицца — Anime Pizza',
}));
</script>

<template>
  <div class="product-page">
    <nav aria-label="Хлебные крошки" class="breadcrumbs">
      <NuxtLink to="/catalog">Каталог</NuxtLink>
      <span aria-hidden="true"> / </span>
      <span aria-current="page">{{ product?.name ?? 'Пицца' }}</span>
    </nav>

    <StateBlock v-if="loading" status="loading" title="Достаём из печи…" />
    <StateBlock v-else-if="error" status="error" :message="error" @retry="load" />

    <article v-else-if="product" class="product-layout">
      <div class="product-layout__art panel-ink halftone">
        <PizzaArt :variant="product.imageVariant" :size="280" :decorative="false" :label="`Пицца «${product.name}»`" />
      </div>

      <div class="product-layout__info">
        <h1 class="fluid-h1">{{ product.name }}</h1>
        <p class="product-layout__desc">{{ product.description }}</p>

        <form class="configurator" @submit.prevent="addToCart">
          <fieldset v-if="product.variants.length > 0" class="configurator__group">
            <legend>Размер</legend>
            <label v-for="variant in product.variants" :key="variant.sizeId" class="chip">
              <input v-model="selection.sizeId" type="radio" name="size" :value="variant.sizeId" />
              <span>{{ variant.label }}<template v-if="variant.diameterCm"> · {{ variant.diameterCm }} см</template></span>
            </label>
          </fieldset>

          <fieldset v-if="product.doughOptions.length > 0" class="configurator__group">
            <legend>Тесто</legend>
            <label v-for="dough in product.doughOptions" :key="dough.id" class="chip">
              <input v-model="selection.doughId" type="radio" name="dough" :value="dough.id" />
              <span>
                {{ dough.label }}
                <template v-if="dough.surchargeMinor > 0"> · +{{ formatPrice({ amountMinor: dough.surchargeMinor, currency: 'RUB' }) }}</template>
              </span>
            </label>
          </fieldset>

          <fieldset v-if="product.ingredients.length > 0" class="configurator__group">
            <legend>Ингредиенты</legend>
            <p id="ingredients-hint" class="configurator__hint">Отметьте дополнительные или снимите отметку, чтобы убрать.</p>
            <label v-for="ingredient in product.ingredients" :key="ingredient.id" class="chip chip--check">
              <input v-model="selection.extras" type="checkbox" :value="ingredient.id" aria-describedby="ingredients-hint" />
              <span>{{ ingredient.name }} · +{{ formatPrice({ amountMinor: ingredient.priceMinor, currency: 'RUB' }) }}</span>
            </label>
          </fieldset>

          <fieldset v-if="product.ingredients.some((i) => i.isDefault)" class="configurator__group">
            <legend>Убрать из состава</legend>
            <label v-for="ingredient in product.ingredients.filter((i) => i.isDefault)" :key="ingredient.id" class="chip chip--check">
              <input v-model="selection.removals" type="checkbox" :value="ingredient.id" />
              <span>Без: {{ ingredient.name }}</span>
            </label>
          </fieldset>

          <fieldset v-if="product.sauces.length > 0" class="configurator__group">
            <legend>Соусы</legend>
            <label v-for="sauce in product.sauces" :key="sauce.id" class="chip chip--check">
              <input v-model="selection.sauces" type="checkbox" :value="sauce.id" />
              <span>{{ sauce.name }} · +{{ formatPrice({ amountMinor: sauce.priceMinor, currency: 'RUB' }) }}</span>
            </label>
          </fieldset>

          <div class="configurator__summary panel-ink" aria-live="polite">
            <div class="configurator__qty">
              <span id="qty-label">Количество</span>
              <QuantityStepper v-model="selection.quantity" label="Количество пицц" aria-labelledby="qty-label" />
            </div>

            <div class="configurator__price">
              <p v-if="priceLoading" class="configurator__price-note" role="status">Считаем цену…</p>
              <p v-else-if="priceError" class="error-msg" role="alert">{{ priceError }}</p>
              <template v-else-if="price">
                <p v-if="sizeFormula" class="configurator__formula">
                  <span class="visually-hidden">Базовая цена с учётом размера: </span>{{ sizeFormula }}
                </p>
                <ul v-if="price.breakdown.length > 0" class="configurator__breakdown">
                  <li v-for="row in price.breakdown" :key="row.label">
                    <span>{{ row.label }}</span>
                    <span>{{ formatPrice({ amountMinor: row.amountMinor, currency: 'RUB' }) }}</span>
                  </li>
                </ul>
                <p class="configurator__total">
                  Итого:
                  <strong>{{ totalPrice !== null ? formatPrice({ amountMinor: totalPrice, currency: 'RUB' }) : '—' }}</strong>
                </p>
              </template>
            </div>

            <button
              type="submit"
              class="btn btn--primary configurator__submit"
              :disabled="adding || priceLoading || !product.isAvailable"
            >
              {{ adding ? 'Добавляем…' : 'В корзину' }}
            </button>
          </div>
        </form>
      </div>
    </article>
  </div>
</template>

<style scoped>
.breadcrumbs {
  font-size: 0.9rem;
  opacity: 0.8;
}

.breadcrumbs a {
  color: inherit;
}

.product-layout {
  display: grid;
  grid-template-columns: minmax(16rem, 24rem) minmax(0, 1fr);
  gap: 2rem;
  margin-top: 1rem;
}

.product-layout__art {
  display: flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 0;
  padding: clamp(1rem, 5vw, 2rem);
  background: var(--color-cream);
  align-self: start;
}

.product-layout__info {
  min-inline-size: 0;
}

.product-layout__desc {
  max-width: 56ch;
}

.configurator {
  margin-top: 1rem;
  display: grid;
  gap: 1.25rem;
}

.configurator__group {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.configurator__group legend {
  font-weight: 800;
  font-family: var(--font-display);
  font-size: 0.95rem;
  padding: 0;
  margin-bottom: 0.4rem;
  width: 100%;
}

.configurator__hint {
  width: 100%;
  margin: 0;
  font-size: 0.85rem;
  opacity: 0.75;
}

.chip {
  display: inline-flex;
}

.chip input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}

.chip span {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 1rem;
  border: 3px solid var(--color-graphite);
  border-radius: 999px;
  background: var(--color-paper);
  font-weight: 700;
  cursor: pointer;
}

.chip input:checked + span {
  background: var(--color-golden);
}

.chip--check input:checked + span {
  background: var(--color-pink);
}

.chip input:focus-visible + span {
  outline: 3px solid var(--color-primary);
  outline-offset: 2px;
}

.configurator__summary {
  background: var(--color-cream);
  padding: 1.25rem;
  display: grid;
  gap: 1rem;
}

.configurator__qty {
  display: flex;
  align-items: center;
  gap: 1rem;
  font-weight: 700;
}

.configurator__price-note {
  margin: 0;
  font-weight: 700;
}

.configurator__formula {
  margin: 0 0 0.5rem;
  font-weight: 800;
  overflow-wrap: break-word;
}

.configurator__breakdown {
  list-style: none;
  margin: 0 0 0.5rem;
  padding: 0;
  display: grid;
  gap: 0.25rem;
  font-size: 0.9rem;
}

.configurator__breakdown li {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.configurator__total {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.15rem;
  font-weight: 800;
}

.configurator__submit {
  justify-self: start;
}

@media (max-width: 46rem) {
  .product-layout {
    grid-template-columns: 1fr;
  }
}
</style>
