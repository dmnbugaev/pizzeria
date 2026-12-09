<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useApi } from '~/composables/useApi';
import { useCartStore } from '~/stores/cart';
import { useAuthStore } from '~/stores/auth';
import { endpoints } from '~/utils/endpoints';
import { ApiError, describeError } from '~/utils/api-error';
import { formatPrice } from '~/utils/format';
import type { CheckoutQuote, FulfillmentMethod, PaymentMethod } from '~/types/api';

useHead({ title: 'Оформление заказа — Anime Pizza' });

const api = useApi();
const cart = useCartStore();
const auth = useAuthStore();
const { announce } = useLiveAnnouncer();

const loadingCart = ref(true);
const cartError = ref('');

const form = reactive({
  customerName: '',
  phone: '',
  email: '',
  comment: '',
  fulfillment: 'PICKUP' as FulfillmentMethod,
  address: '',
  apartment: '',
  entrance: '',
  floor: '',
  addressComment: '',
  promotionCode: '',
  paymentMethod: 'ONLINE' as PaymentMethod,
});

const quote = ref<CheckoutQuote | null>(null);
const quoteLoading = ref(false);
const quoteError = ref('');

const confirming = ref(false);
const confirmError = ref('');
const confirmedOrderId = ref<string | null>(null);

// Ключ идемпотентности живёт до успешного подтверждения:
// повторные сабмиты (двойной клик, ретрай) не создают дубль заказа.
let idempotencyKey = crypto.randomUUID();

const isDelivery = computed(() => form.fulfillment === 'DELIVERY');

const quoteExpired = computed(() => {
  if (!quote.value) return false;
  return new Date(quote.value.expiresAt).getTime() <= Date.now();
});

onMounted(async () => {
  loadingCart.value = true;
  await cart.fetchCart();
  cartError.value = cart.error ?? '';
  if (auth.user) {
    form.customerName = auth.user.name;
    form.email = auth.user.email;
  }
  loadingCart.value = false;
});

async function requestQuote() {
  if (!cart.cart || quoteLoading.value) return;
  quoteLoading.value = true;
  quoteError.value = '';
  confirmError.value = '';
  quote.value = null;
  try {
    quote.value = await api.post<CheckoutQuote>(endpoints.checkout.quote, {
      cartId: cart.cart.id,
      fulfillmentMethod: form.fulfillment,
      contact: {
        customerName: form.customerName,
        phone: form.phone,
        email: form.email || undefined,
        comment: form.comment || undefined,
      },
      deliveryAddress: isDelivery.value
        ? {
            address: form.address,
            apartment: form.apartment || undefined,
            entrance: form.entrance || undefined,
            floor: form.floor || undefined,
            comment: form.addressComment || undefined,
          }
        : undefined,
      promotionCode: form.promotionCode || undefined,
    });
    // Новый расчёт — новая попытка подтверждения с новым ключом.
    idempotencyKey = crypto.randomUUID();
  } catch (e) {
    quoteError.value = describeError(e);
    if (e instanceof ApiError && e.code === 'CART_PRICE_CHANGED') {
      await cart.fetchCart();
      announce('Цены в корзине изменились — проверьте состав');
    }
  } finally {
    quoteLoading.value = false;
  }
}

async function confirmOrder() {
  if (!quote.value || confirming.value || confirmedOrderId.value) return;
  confirming.value = true;
  confirmError.value = '';
  try {
    const result = await api.post<{ orderId: string; paymentUrl: string | null }>(endpoints.checkout.confirm, {
      quoteId: quote.value.id,
      paymentMethod: form.paymentMethod,
      idempotencyKey,
    });
    confirmedOrderId.value = result.orderId;
    cart.$reset();
    announce('Заказ оформлен');
    if (result.paymentUrl) {
      // Демо-эквайринг: внешняя (или внутренняя) страница оплаты.
      window.location.assign(result.paymentUrl);
      return;
    }
    await navigateTo(`/orders/${result.orderId}`);
  } catch (e) {
    confirmError.value = describeError(e);
    if (e instanceof ApiError && (e.code === 'CART_PRICE_CHANGED' || e.code === 'RESOURCE_CONFLICT')) {
      quote.value = null;
      await cart.fetchCart();
      announce('Расчёт устарел — запросите его заново');
    }
  } finally {
    confirming.value = false;
  }
}
</script>

<template>
  <div class="checkout">
    <h1 class="fluid-h1">Оформление заказа</h1>

    <StateBlock v-if="loadingCart" status="loading" title="Проверяем корзину…" />
    <StateBlock v-else-if="cartError" status="error" :message="cartError" />
    <StateBlock v-else-if="cart.isEmpty" status="empty" title="Корзина пуста" message="Сначала добавьте пиццу — без неё заказ не соберётся.">
      <NuxtLink to="/catalog" class="btn btn--primary">В каталог</NuxtLink>
    </StateBlock>

    <div v-else class="checkout__layout">
      <form class="checkout__form" @submit.prevent="requestQuote">
        <fieldset class="checkout__group panel-ink">
          <legend>Контакты</legend>
          <div class="field">
            <label for="co-name">Имя</label>
            <input id="co-name" v-model="form.customerName" type="text" class="input" autocomplete="name" required minlength="2" maxlength="80" />
          </div>
          <div class="field">
            <label for="co-phone">Телефон</label>
            <p id="co-phone-hint" class="field__hint">Формат: +7 и 10 цифр</p>
            <input
              id="co-phone"
              v-model="form.phone"
              type="tel"
              class="input"
              autocomplete="tel"
              required
              pattern="^\+7\d{10}$"
              aria-describedby="co-phone-hint"
              placeholder="+79001234567"
            />
          </div>
          <div class="field">
            <label for="co-email">Эл. почта (необязательно)</label>
            <input id="co-email" v-model="form.email" type="email" class="input" autocomplete="email" />
          </div>
          <div class="field">
            <label for="co-comment">Комментарий к заказу (необязательно)</label>
            <textarea id="co-comment" v-model="form.comment" class="input" rows="2" maxlength="1000" />
          </div>
        </fieldset>

        <fieldset class="checkout__group panel-ink">
          <legend>Способ получения</legend>
          <div class="checkout__radios" role="presentation">
            <label class="chip">
              <input v-model="form.fulfillment" type="radio" name="fulfillment" value="PICKUP" @change="quote = null" />
              <span>Самовывоз</span>
            </label>
            <label class="chip">
              <input v-model="form.fulfillment" type="radio" name="fulfillment" value="DELIVERY" @change="quote = null" />
              <span>Доставка</span>
            </label>
          </div>

          <template v-if="isDelivery">
            <div class="field">
              <label for="co-address">Адрес</label>
              <input
                id="co-address"
                v-model="form.address"
                type="text"
                class="input"
                autocomplete="street-address"
                :required="isDelivery"
                minlength="5"
                maxlength="250"
                placeholder="Улица, дом"
              />
            </div>
            <div class="checkout__address-grid">
              <div class="field">
                <label for="co-apartment">Квартира</label>
                <input id="co-apartment" v-model="form.apartment" type="text" class="input" maxlength="30" />
              </div>
              <div class="field">
                <label for="co-entrance">Подъезд</label>
                <input id="co-entrance" v-model="form.entrance" type="text" class="input" maxlength="20" />
              </div>
              <div class="field">
                <label for="co-floor">Этаж</label>
                <input id="co-floor" v-model="form.floor" type="text" class="input" maxlength="20" />
              </div>
            </div>
            <div class="field">
              <label for="co-address-comment">Комментарий курьеру (необязательно)</label>
              <textarea id="co-address-comment" v-model="form.addressComment" class="input" rows="2" maxlength="500" />
            </div>
          </template>
          <p v-else class="field__hint">Забрать: Токио-Сити, ул. Сакуры, 8. Обычно готово через 20–30 минут.</p>
        </fieldset>

        <fieldset class="checkout__group panel-ink">
          <legend>Промокод</legend>
          <div class="field">
            <label for="co-promo">Промокод (необязательно)</label>
            <input id="co-promo" v-model="form.promotionCode" type="text" class="input" maxlength="40" placeholder="WELCOME10" />
          </div>
        </fieldset>

        <p v-if="quoteError" class="error-msg" role="alert">{{ quoteError }}</p>

        <button type="submit" class="btn btn--golden" :disabled="quoteLoading">
          {{ quoteLoading ? 'Считаем…' : 'Рассчитать заказ' }}
        </button>
      </form>

      <aside class="checkout__summary" aria-labelledby="quote-title">
        <div class="panel-ink checkout__quote">
          <h2 id="quote-title" class="checkout__quote-title">Ваш заказ</h2>

          <ul class="checkout__items">
            <li v-for="item in cart.items" :key="item.id">
              <span>{{ item.productName }} × {{ item.quantity }}</span>
              <span>{{ formatPrice(item.lineTotal) }}</span>
            </li>
          </ul>

          <template v-if="quote">
            <dl class="checkout__calc" aria-live="polite">
              <div>
                <dt>Сумма</dt>
                <dd>{{ formatPrice(quote.calculation.subtotal) }}</dd>
              </div>
              <div>
                <dt>Скидка</dt>
                <dd>−{{ formatPrice(quote.calculation.discount) }}</dd>
              </div>
              <div>
                <dt>Доставка</dt>
                <dd>{{ formatPrice(quote.calculation.deliveryCost) }}</dd>
              </div>
              <div class="checkout__total">
                <dt>Итого</dt>
                <dd>{{ formatPrice(quote.calculation.total) }}</dd>
              </div>
            </dl>
            <p class="checkout__eta">
              Готовность: ~{{ quote.predictedPreparationMinutes }} мин<template v-if="quote.predictedDeliveryMinutes !== null">
                + доставка ~{{ quote.predictedDeliveryMinutes }} мин</template>.
              Расчёт действует до {{ formatTime(quote.expiresAt) }}.
            </p>
            <p v-if="quoteExpired" class="error-msg" role="alert">Расчёт устарел — нажмите «Рассчитать заказ» ещё раз.</p>

            <fieldset class="checkout__group checkout__payment">
              <legend>Оплата</legend>
              <div class="checkout__radios">
                <label class="chip">
                  <input v-model="form.paymentMethod" type="radio" name="payment" value="ONLINE" />
                  <span>Онлайн (демо)</span>
                </label>
                <label class="chip">
                  <input v-model="form.paymentMethod" type="radio" name="payment" value="ON_RECEIPT" />
                  <span>При получении</span>
                </label>
              </div>
            </fieldset>

            <button
              type="button"
              class="btn btn--primary checkout__confirm"
              :disabled="confirming || quoteExpired || confirmedOrderId !== null"
              @click="confirmOrder"
            >
              {{ confirming ? 'Оформляем…' : `Подтвердить · ${formatPrice(quote.calculation.total)}` }}
            </button>
          </template>

          <p v-else class="checkout__hint">Заполните форму и нажмите «Рассчитать заказ» — покажем скидку, доставку и время готовности.</p>

          <!-- Ошибка подтверждения живёт вне v-if="quote": при CART_PRICE_CHANGED
               расчёт сбрасывается, но ошибка должна остаться видимой. -->
          <p v-if="confirmError" class="error-msg" role="alert">{{ confirmError }}</p>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.checkout h1 {
  margin-top: 0.5rem;
}

.checkout__layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(18rem, 24rem);
  gap: 1.5rem;
  margin-top: 1.5rem;
  align-items: start;
}

.checkout__form {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;
  min-inline-size: 0;
}

.checkout__summary {
  min-inline-size: 0;
}

.checkout__group {
  background: var(--color-paper);
  padding: 1.25rem;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.9rem;
  border-radius: 1.25rem;
  /* fieldset по умолчанию имеет min-inline-size: min-content — сбрасываем. */
  min-inline-size: 0;
}

.checkout__group legend {
  font-family: var(--font-display);
  font-weight: 800;
  padding: 0 0.4rem;
}

.checkout__radios {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.checkout__address-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(9rem, 100%), 1fr));
  gap: 0.75rem;
}

.field {
  display: grid;
  gap: 0.35rem;
  min-inline-size: 0;
}

.field .input {
  inline-size: 100%;
  min-inline-size: 0;
}

.field label {
  font-weight: 700;
}

.field__hint {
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

.chip input:focus-visible + span {
  outline: 3px solid var(--color-primary);
  outline-offset: 2px;
}

.checkout__quote {
  background: var(--color-cream);
  padding: 1.5rem;
  position: sticky;
  top: 6rem;
  display: grid;
  gap: 1rem;
}

.checkout__quote-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 800;
}

.checkout__items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.35rem;
  font-size: 0.9rem;
}

.checkout__items li {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.checkout__calc {
  margin: 0;
  display: grid;
  gap: 0.4rem;
  border-top: 2px dashed rgb(32 32 39 / 0.3);
  padding-top: 0.75rem;
}

.checkout__calc > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.checkout__calc dt {
  opacity: 0.8;
}

.checkout__calc dd {
  margin: 0;
  font-weight: 700;
}

.checkout__total {
  font-family: var(--font-display);
  font-size: 1.1rem;
}

.checkout__total dd {
  font-weight: 900;
}

.checkout__eta {
  margin: 0;
  font-size: 0.85rem;
  opacity: 0.8;
}

.checkout__payment {
  padding: 0;
  background: transparent;
  border: 0;
  box-shadow: none;
}

.checkout__payment legend {
  font-family: var(--font-body);
  font-weight: 700;
  padding: 0;
  margin-bottom: 0.4rem;
}

.checkout__confirm {
  justify-self: stretch;
  text-align: center;
}

.checkout__hint {
  margin: 0;
  font-size: 0.9rem;
  opacity: 0.75;
}

@media (max-width: 56rem) {
  .checkout__layout {
    grid-template-columns: 1fr;
  }

  .checkout__quote {
    position: static;
  }
}
</style>
