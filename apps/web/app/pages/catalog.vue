<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useApi } from '~/composables/useApi';
import { useCartStore } from '~/stores/cart';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import type { Category, Product, ProductsPage } from '~/types/api';

useHead({ title: 'Каталог — Anime Pizza' });

const route = useRoute();
const router = useRouter();
const api = useApi();
const cart = useCartStore();
const { announce } = useLiveAnnouncer();

const PAGE_SIZE = 12;

const categories = ref<Category[]>([]);
const page = ref<ProductsPage | null>(null);
const loading = ref(true);
const error = ref('');

const filters = reactive({
  search: String(route.query.q ?? ''),
  categoryId: String(route.query.category ?? ''),
  minPrice: String(route.query.min ?? ''),
  maxPrice: String(route.query.max ?? ''),
  sort: String(route.query.sort ?? 'popular'),
  page: Number(route.query.page ?? 1) || 1,
});

const sortOptions = [
  { value: 'popular', label: 'Сначала популярные' },
  { value: 'price-asc', label: 'Сначала дешевле' },
  { value: 'price-desc', label: 'Сначала дороже' },
  { value: 'name', label: 'По названию' },
];

const totalPages = computed(() => {
  if (!page.value || page.value.limit === 0) return 1;
  return Math.max(1, Math.ceil(page.value.total / page.value.limit));
});

async function loadCategories() {
  try {
    categories.value = await api.get<Category[]>(endpoints.menu.categories);
  } catch {
    // Категории — вспомогательный фильтр; основная ошибка покажется при загрузке товаров.
    categories.value = [];
  }
}

async function loadProducts() {
  loading.value = true;
  error.value = '';
  try {
    page.value = await api.get<ProductsPage>(endpoints.menu.products, {
      q: filters.search || undefined,
      categoryId: filters.categoryId || undefined,
      minPriceMinor: filters.minPrice ? Number(filters.minPrice) * 100 : undefined,
      maxPriceMinor: filters.maxPrice ? Number(filters.maxPrice) * 100 : undefined,
      sort: filters.sort,
      page: filters.page,
      limit: PAGE_SIZE,
    });
  } catch (e) {
    error.value = describeError(e);
    page.value = null;
  } finally {
    loading.value = false;
  }
}

function syncQuery() {
  router.replace({
    query: {
      q: filters.search || undefined,
      category: filters.categoryId || undefined,
      min: filters.minPrice || undefined,
      max: filters.maxPrice || undefined,
      sort: filters.sort !== 'popular' ? filters.sort : undefined,
      page: filters.page > 1 ? filters.page : undefined,
    },
  });
}

function applyFilters() {
  filters.page = 1;
  syncQuery();
  loadProducts();
}

function resetFilters() {
  filters.search = '';
  filters.categoryId = '';
  filters.minPrice = '';
  filters.maxPrice = '';
  filters.sort = 'popular';
  applyFilters();
}

function goToPage(next: number) {
  filters.page = Math.min(totalPages.value, Math.max(1, next));
  syncQuery();
  loadProducts();
}

async function addToCart(product: Product) {
  try {
    await cart.addItem({ productId: product.id, quantity: 1 });
    announce(`«${product.name}» добавлена в корзину`);
  } catch (e) {
    announce(describeError(e));
  }
}

watch(
  () => filters.sort,
  () => applyFilters(),
);

onMounted(() => {
  loadCategories();
  loadProducts();
});
</script>

<template>
  <div class="catalog">
    <h1 class="fluid-h1">Каталог</h1>

    <div class="catalog__search" role="search">
      <form method="GET" class="filters panel-ink" @submit.prevent="applyFilters">
        <div class="filters__row">
          <div class="field filters__search">
            <label for="catalog-q">Поиск по названию</label>
            <input
              id="catalog-q"
              v-model="filters.search"
              type="search"
              class="input"
              placeholder="Например, «Нептун»"
              enterkeyhint="search"
            />
          </div>

          <div class="field">
            <label for="catalog-sort">Сортировка</label>
            <select id="catalog-sort" v-model="filters.sort" class="input">
              <option v-for="option in sortOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>
        </div>

        <fieldset v-if="categories.length > 0" class="filters__categories">
          <legend>Категория</legend>
          <label class="chip">
            <input v-model="filters.categoryId" type="radio" name="category" value="" @change="applyFilters" />
            <span>Все</span>
          </label>
          <label v-for="category in categories" :key="category.id" class="chip">
            <input v-model="filters.categoryId" type="radio" name="category" :value="category.id" @change="applyFilters" />
            <span>{{ category.name }}</span>
          </label>
        </fieldset>

        <div class="filters__row filters__price">
          <div class="field">
            <label for="price-min">Цена от, ₽</label>
            <input id="price-min" v-model="filters.minPrice" type="number" class="input" min="0" inputmode="numeric" />
          </div>
          <div class="field">
            <label for="price-max">Цена до, ₽</label>
            <input id="price-max" v-model="filters.maxPrice" type="number" class="input" min="0" inputmode="numeric" />
          </div>
          <div class="filters__actions">
            <button type="submit" class="btn btn--primary btn--sm">Показать</button>
            <button type="button" class="btn btn--ghost btn--sm" @click="resetFilters">Сбросить</button>
          </div>
        </div>
      </form>
    </div>

    <StateBlock v-if="loading" status="loading" title="Печём список…" />
    <StateBlock v-else-if="error" status="error" :message="error" @retry="loadProducts" />
    <StateBlock
      v-else-if="!page || page.items.length === 0"
      status="empty"
      title="Ничего не нашлось"
      message="Попробуйте смягчить фильтры или поискать другую пиццу."
    />

    <template v-else>
      <p class="catalog__count" aria-live="polite">
        Найдено: {{ formatItemsCount(page.total) }}
      </p>
      <ul class="card-grid">
        <li v-for="product in page.items" :key="product.id">
          <ProductCard :product="product" @add="addToCart" />
        </li>
      </ul>

      <nav v-if="totalPages > 1" class="pagination" aria-label="Страницы каталога">
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="filters.page <= 1"
          @click="goToPage(filters.page - 1)"
        >
          ← Назад
        </button>
        <p class="pagination__info">
          Страница {{ filters.page }} из {{ totalPages }}
        </p>
        <button
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="filters.page >= totalPages"
          @click="goToPage(filters.page + 1)"
        >
          Вперёд →
        </button>
      </nav>
    </template>
  </div>
</template>

<style scoped>
.catalog h1 {
  margin-top: 0.5rem;
}

.catalog__search {
  display: block;
}

.filters {
  background: var(--color-cream);
  padding: 1.25rem;
  display: grid;
  gap: 1rem;
}

.filters__row {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
  align-items: flex-end;
}

.filters__search {
  flex: 1 1 16rem;
}

.filters__categories {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.filters__categories legend {
  font-weight: 700;
  padding: 0;
  margin-right: 0.5rem;
  float: left;
  line-height: 2.4rem;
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

.chip input:focus-visible + span {
  outline: 3px solid var(--color-primary);
  outline-offset: 2px;
}

.filters__price .field {
  width: 10rem;
}

.filters__actions {
  display: flex;
  gap: 0.5rem;
}

.catalog__count {
  margin: 1.25rem 0 0.25rem;
  font-weight: 700;
  opacity: 0.75;
}

.card-grid {
  list-style: none;
  margin: 1rem 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 1.25rem;
}

.pagination {
  margin-top: 2rem;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
}

.pagination__info {
  margin: 0;
  font-weight: 700;
}
</style>
