<script setup lang="ts">
import type { Product } from '~/types/api';

defineProps<{ product: Product }>();

const emit = defineEmits<{ add: [product: Product] }>();
</script>

<template>
  <article class="product-card panel-ink" :class="{ 'product-card--off': !product.isAvailable }">
    <NuxtLink :to="`/product/${product.id}`" class="product-card__art" :aria-label="`Открыть «${product.name}»`">
      <PizzaArt :variant="product.imageVariant" :size="148" />
      <span v-if="product.isNew" class="sticker sticker--pink product-card__badge">Новинка</span>
      <span v-else-if="product.isPopular" class="sticker product-card__badge">Хит</span>
    </NuxtLink>

    <div class="product-card__body">
      <h3 class="product-card__name">
        <NuxtLink :to="`/product/${product.id}`">{{ product.name }}</NuxtLink>
      </h3>
      <p class="product-card__desc">{{ product.description }}</p>
      <p v-if="product.spicyLevel > 0" class="product-card__spicy" :aria-label="`Острота: ${product.spicyLevel} из 3`">
        <span aria-hidden="true">{{ '🌶️'.repeat(product.spicyLevel) }}</span>
      </p>
    </div>

    <div class="product-card__foot">
      <PriceTag :price="product.basePrice" />
      <button
        v-if="product.isAvailable"
        type="button"
        class="btn btn--primary btn--sm"
        :aria-label="`Добавить «${product.name}» в корзину`"
        @click="emit('add', product)"
      >
        В корзину
      </button>
      <span v-else class="product-card__off-label">Нет в наличии</span>
    </div>
  </article>
</template>

<style scoped>
.product-card {
  display: flex;
  flex-direction: column;
  background: var(--color-paper);
  overflow: hidden;
}

.product-card__art {
  position: relative;
  display: flex;
  justify-content: center;
  padding: 1rem;
  background: var(--color-cream);
  background-image: radial-gradient(rgb(32 32 39 / 0.08) 1.5px, transparent 1.5px);
  background-size: 14px 14px;
  border-bottom: 3px solid var(--color-graphite);
}

.product-card__badge {
  position: absolute;
  top: 0.6rem;
  left: 0.6rem;
}

.product-card__body {
  padding: 0.9rem 1rem 0;
  flex: 1;
}

.product-card__name {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 800;
}

.product-card__name a {
  color: inherit;
  text-decoration: none;
}

.product-card__name a:hover {
  text-decoration: underline;
  text-decoration-thickness: 3px;
  text-decoration-color: var(--color-primary);
}

.product-card__desc {
  margin: 0.4rem 0 0;
  font-size: 0.85rem;
  opacity: 0.8;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.product-card__spicy {
  margin: 0.3rem 0 0;
  font-size: 0.85rem;
}

.product-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.9rem 1rem 1rem;
}

.product-card--off .product-card__art {
  filter: grayscale(0.7);
}

.product-card__off-label {
  font-weight: 700;
  font-size: 0.85rem;
  opacity: 0.65;
}
</style>
