<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useApi } from '~/composables/useApi';
import { useCartStore } from '~/stores/cart';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import type { Product, ProductsPage } from '~/types/api';

useHead({
  title: 'Anime Pizza — пицца, от которой мяукает Токио',
  meta: [{ name: 'description', content: 'Аниме-пиццерия: авторские пиццы, расчёт стоимости и времени доставки, маскот Аки.' }],
});

const api = useApi();
const cart = useCartStore();
const { announce } = useLiveAnnouncer();

const popular = ref<Product[]>([]);
const fresh = ref<Product[]>([]);
const loading = ref(true);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [popularPage, freshPage] = await Promise.all([
      api.get<ProductsPage>(endpoints.menu.products, { isPopular: true, limit: 4 }),
      api.get<ProductsPage>(endpoints.menu.products, { isNew: true, limit: 4 }),
    ]);
    popular.value = popularPage.items;
    fresh.value = freshPage.items;
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

async function addToCart(product: Product) {
  try {
    await cart.addItem({ productId: product.id, quantity: 1 });
    announce(`«${product.name}» добавлена в корзину`);
  } catch (e) {
    announce(describeError(e));
  }
}

onMounted(load);
</script>

<template>
  <div class="home">
    <!-- Hero -->
    <section class="hero panel-ink" aria-labelledby="hero-title">
      <MangaBurst corner="tr" class="hero__burst" />
      <div class="hero__text">
        <p class="sticker">Прогноз времени до заказа</p>
        <h1 id="hero-title" class="fluid-h1 text-balance">
          Пицца, от которой мяукает Токио
        </h1>
        <p class="hero__lead">
          Тянущийся сыр, драматичные лучи скорости и лиса-повар Аки.
          Собери свою легендарную пиццу — с тестом, соусами и топпингами на выбор.
        </p>
        <div class="hero__cta">
          <NuxtLink to="/catalog" class="btn btn--primary">Выбрать пиццу</NuxtLink>
          <NuxtLink to="/demo" class="btn btn--ghost">Демо паттернов</NuxtLink>
        </div>
      </div>
      <div class="hero__art">
        <MascotAki :size="220" mood="cooking" />
      </div>
    </section>

    <!-- Популярное -->
    <section aria-labelledby="popular-title" class="home__section">
      <div class="home__section-head">
        <h2 id="popular-title" class="fluid-h2">Популярное</h2>
        <NuxtLink to="/catalog" class="home__more">Весь каталог →</NuxtLink>
      </div>
      <StateBlock v-if="loading" status="loading" />
      <StateBlock v-else-if="error" status="error" :message="error" @retry="load" />
      <StateBlock v-else-if="popular.length === 0" status="empty" message="Популярные пиццы ещё не определились — загляните в каталог." />
      <ul v-else class="card-grid">
        <li v-for="product in popular" :key="product.id">
          <ProductCard :product="product" @add="addToCart" />
        </li>
      </ul>
    </section>

    <!-- Акции -->
    <section id="promo" aria-labelledby="promo-title" class="home__section">
      <h2 id="promo-title" class="fluid-h2">Акции</h2>
      <div class="promo-grid">
        <article class="promo-card panel-ink halftone-pink">
          <h3>WELCOME10</h3>
          <p>Скидка 10% на заказ от 500 ₽ по промокоду <strong>WELCOME10</strong>. Точную сумму покажет расчёт.</p>
        </article>
        <article class="promo-card panel-ink">
          <h3>Бесплатная доставка</h3>
          <p>В центре — от 2000 ₽ после скидок. Порог и стоимость по вашему адресу видны до подтверждения.</p>
        </article>
        <article class="promo-card panel-ink halftone">
          <h3>Комбо от 999 ₽</h3>
          <p>Пицца, напитки и закуски в одном наборе. Состав и фиксированная цена указаны в карточке комбо.</p>
        </article>
      </div>
    </section>

    <!-- Новинки -->
    <section v-if="!loading && !error && fresh.length > 0" aria-labelledby="fresh-title" class="home__section">
      <div class="home__section-head">
        <h2 id="fresh-title" class="fluid-h2">Новинки</h2>
      </div>
      <ul class="card-grid">
        <li v-for="product in fresh" :key="product.id">
          <ProductCard :product="product" @add="addToCart" />
        </li>
      </ul>
    </section>

    <!-- Доставка -->
    <section id="delivery" aria-labelledby="delivery-title" class="home__section">
      <h2 id="delivery-title" class="fluid-h2">Доставка и самовывоз</h2>
      <div class="delivery panel-ink manga-lines">
        <div class="delivery__item">
          <h3>Доставка</h3>
          <p>По городу от 30 минут по оценке модели. Точный прогноз зависит от загрузки кухни и адреса.</p>
        </div>
        <div class="delivery__item">
          <h3>Самовывоз</h3>
          <p>Токио-Сити, ул. Сакуры, 8. Время готовности к выдаче показывается до оформления.</p>
        </div>
        <div class="delivery__item">
          <h3>Оплата</h3>
          <p>Онлайн картой (демо-эквайринг) или при получении — наличными и картой.</p>
        </div>
      </div>
    </section>

    <!-- Преимущества -->
    <section aria-labelledby="why-title" class="home__section">
      <h2 id="why-title" class="fluid-h2">Почему мы</h2>
      <ul class="why-grid">
        <li class="why-card panel-ink">
          <span class="why-card__emoji" aria-hidden="true">🍕</span>
          <h3>Живая печь</h3>
          <p>Выпекаем при 450°C за 90 секунд — корочка с леопардовыми пятнами.</p>
        </li>
        <li class="why-card panel-ink">
          <span class="why-card__emoji" aria-hidden="true">⚡</span>
          <h3>Статус в реальном времени</h3>
          <p>Следите за заказом по таймлайну: от подтверждения до курьера у двери.</p>
        </li>
        <li class="why-card panel-ink">
          <span class="why-card__emoji" aria-hidden="true">🎨</span>
          <h3>Конструктор</h3>
          <p>Размер, тесто, соусы и топпинги — цена пересчитывается честно, по формуле.</p>
        </li>
        <li class="why-card panel-ink">
          <span class="why-card__emoji" aria-hidden="true">🦊</span>
          <h3>Аки одобряет</h3>
          <p>Каждую рецептуру дегустирует маскот. Ни одна пицца не ушла без лайка хвостом.</p>
        </li>
      </ul>
    </section>

    <!-- FAQ -->
    <section aria-labelledby="faq-title" class="home__section">
      <h2 id="faq-title" class="fluid-h2">Вопросы и ответы</h2>
      <div class="faq">
        <details class="faq__item panel-ink">
          <summary>Можно ли изменить заказ после оформления?</summary>
          <p>Да, пока заказ не подтверждён кухней. Кнопка отмены доступна в карточке заказа в личном кабинете.</p>
        </details>
        <details class="faq__item panel-ink">
          <summary>Что такое демо-оплата?</summary>
          <p>Это учебный проект: платёжный шлюз эмулируется, деньги не списываются. Исход оплаты можно выбрать на странице оформления.</p>
        </details>
        <details class="faq__item panel-ink">
          <summary>Есть ли безглютеновое тесто?</summary>
          <p>Да, в конфигураторе пиццы выберите тесто «Безглютеновое» — доплата посчитается автоматически.</p>
        </details>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home__section {
  margin-top: 3rem;
}

.home__section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.home__more {
  font-weight: 800;
  color: var(--color-primary);
}

.hero {
  position: relative;
  display: grid;
  grid-template-columns: 1.2fr 0.8fr;
  align-items: center;
  gap: 2rem;
  padding: 2.5rem 2rem;
  background: var(--color-golden);
  overflow: hidden;
}

.hero__burst {
  color: rgb(32 32 39 / 0.25);
}

.hero__text {
  position: relative;
}

.hero__lead {
  max-width: 46ch;
  font-size: 1.1rem;
}

.hero__cta {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-top: 1.25rem;
}

.hero__art {
  display: flex;
  justify-content: center;
}

.card-grid {
  list-style: none;
  margin: 1rem 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 1.25rem;
}

.promo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  gap: 1.25rem;
  margin-top: 1rem;
}

.promo-card {
  padding: 1.5rem;
  background: var(--color-paper);
}

.promo-card h3 {
  margin: 0 0 0.5rem;
  font-family: var(--font-display);
  font-size: 1.4rem;
  font-weight: 900;
  color: var(--color-primary);
}

.promo-card p {
  margin: 0;
}

.delivery {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: 1.5rem;
  padding: 1.75rem;
  background: var(--color-paper);
  margin-top: 1rem;
}

.delivery__item h3 {
  margin: 0 0 0.4rem;
  font-family: var(--font-display);
  font-weight: 800;
}

.delivery__item p {
  margin: 0;
}

.why-grid {
  list-style: none;
  margin: 1rem 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: 1.25rem;
}

.why-card {
  padding: 1.5rem;
  background: var(--color-cream);
}

.why-card__emoji {
  font-size: 2rem;
}

.why-card h3 {
  margin: 0.5rem 0 0.4rem;
  font-family: var(--font-display);
  font-weight: 800;
}

.why-card p {
  margin: 0;
}

.faq {
  display: grid;
  gap: 0.75rem;
  margin-top: 1rem;
}

.faq__item {
  background: var(--color-paper);
  padding: 0;
}

.faq__item summary {
  cursor: pointer;
  padding: 1rem 1.25rem;
  font-weight: 700;
  min-height: 48px;
}

.faq__item p {
  margin: 0;
  padding: 0 1.25rem 1rem;
}

@media (max-width: 46rem) {
  .hero {
    grid-template-columns: 1fr;
    padding: 1.75rem 1.25rem;
  }

  .hero__art {
    order: -1;
  }
}
</style>
