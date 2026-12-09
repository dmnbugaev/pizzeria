<script setup lang="ts">
import { nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useApi } from '~/composables/useApi';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import { formatPrice } from '~/utils/format';
import type { FulfillmentMethod, MathModelResult } from '~/types/api';

useHead({ title: 'Математическая модель — Anime Pizza' });

const api = useApi();

interface ItemRow {
  productId: string;
  quantity: number;
  basePriceRub: number;
  sizeCoefficient: number;
  doughSurchargeRub: number;
  addonsRub: string;
}

const form = reactive({
  items: [
    { productId: 'pizza-1', quantity: 1, basePriceRub: 590, sizeCoefficient: 1, doughSurchargeRub: 0, addonsRub: '' },
  ] as ItemRow[],
  fulfillmentMethod: 'DELIVERY' as FulfillmentMethod,
  distanceKm: 3,
  promotionPercent: 0,
  deliveryBaseRub: 149,
  perKmRateRub: 25,
  freeThresholdRub: 1490,
});

const result = ref<MathModelResult | null>(null);
const loading = ref(false);
const error = ref('');

function addItem() {
  form.items.push({
    productId: `pizza-${form.items.length + 1}`,
    quantity: 1,
    basePriceRub: 590,
    sizeCoefficient: 1,
    doughSurchargeRub: 0,
    addonsRub: '',
  });
}

function removeItem(index: number) {
  form.items.splice(index, 1);
}

async function calculate() {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  result.value = null;
  try {
    result.value = await api.post<MathModelResult>(endpoints.mathModel.calculate, {
      items: form.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        basePriceMinor: Math.round(item.basePriceRub * 100),
        sizeCoefficient: item.sizeCoefficient,
        doughSurchargeMinor: Math.round(item.doughSurchargeRub * 100),
        addonPricesMinor: item.addonsRub
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
          .map((v) => Math.round(Number(v) * 100)),
      })),
      fulfillmentMethod: form.fulfillmentMethod,
      distanceKm: form.distanceKm,
      promotionPercent: form.promotionPercent,
      deliveryBaseMinor: Math.round(form.deliveryBaseRub * 100),
      perKmRateMinor: Math.round(form.perKmRateRub * 100),
      freeThresholdMinor: form.freeThresholdRub > 0 ? Math.round(form.freeThresholdRub * 100) : null,
    });
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

// --- ECharts: ленивая загрузка только на клиенте ---
const chartsRoot = ref<HTMLElement | null>(null);
let echartsModule: typeof import('echarts') | null = null;
let instances: import('echarts').ECharts[] = [];
let resizeObserver: ResizeObserver | null = null;

async function renderCharts() {
  if (!import.meta.client) return;
  await nextTick();
  const root = chartsRoot.value;
  if (!root || !result.value) return;
  echartsModule ??= await import('echarts');
  for (const instance of instances) instance.dispose();
  instances = [];
  for (const chart of result.value.charts) {
    const el = root.querySelector<HTMLElement>(`[data-chart-id="${chart.id}"]`);
    if (!el) continue;
    const instance = echartsModule.init(el);
    instance.setOption({
      aria: { enabled: true, description: chart.formula },
      tooltip: { trigger: 'axis' },
      legend: { top: 0 },
      grid: { left: 48, right: 16, top: 40, bottom: 40 },
      xAxis: { type: 'category', name: chart.xLabel, data: chart.x },
      yAxis: { type: 'value', name: chart.yLabel },
      series: chart.series.map((s) => ({ name: s.name, type: 'line', smooth: true, data: s.values })),
    });
    instances.push(instance);
  }
}

watch(result, () => void renderCharts());

watch(
  chartsRoot,
  (root) => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (root) {
      resizeObserver = new ResizeObserver(() => {
        for (const instance of instances) instance.resize();
      });
      resizeObserver.observe(root);
    }
  },
  { flush: 'post' },
);

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  for (const instance of instances) instance.dispose();
  instances = [];
});
</script>

<template>
  <div class="math-page">
    <h1 class="fluid-h1">Математическая модель</h1>
    <p class="math-page__lead">
      Формула расчёта заказа: базовая цена × коэффициент размера + доплата за тесто + топпинги,
      затем стратегия скидки и тариф доставки. Расчёт выполняет сервер — здесь только параметры.
    </p>

    <div class="math-page__layout">
      <form class="math-form panel-ink" @submit.prevent="calculate">
        <fieldset>
          <legend>Позиции заказа</legend>
          <div v-for="(item, index) in form.items" :key="index" class="math-form__item">
            <div class="field">
              <label :for="`mi-qty-${index}`">Кол-во</label>
              <input :id="`mi-qty-${index}`" v-model.number="item.quantity" type="number" class="input" min="1" max="20" required />
            </div>
            <div class="field">
              <label :for="`mi-price-${index}`">База, ₽</label>
              <input :id="`mi-price-${index}`" v-model.number="item.basePriceRub" type="number" class="input" min="0" step="1" required />
            </div>
            <div class="field">
              <label :for="`mi-coef-${index}`">Коэф. размера</label>
              <input :id="`mi-coef-${index}`" v-model.number="item.sizeCoefficient" type="number" class="input" min="0.5" max="3" step="0.05" required />
            </div>
            <div class="field">
              <label :for="`mi-dough-${index}`">Тесто, ₽</label>
              <input :id="`mi-dough-${index}`" v-model.number="item.doughSurchargeRub" type="number" class="input" min="0" step="1" />
            </div>
            <div class="field math-form__addons">
              <label :for="`mi-addons-${index}`">Топпинги, ₽ (через запятую)</label>
              <input :id="`mi-addons-${index}`" v-model="item.addonsRub" type="text" class="input" placeholder="59, 79" />
            </div>
            <button
              v-if="form.items.length > 1"
              type="button"
              class="btn btn--ghost btn--sm"
              :aria-label="`Удалить позицию ${index + 1}`"
              @click="removeItem(index)"
            >
              ✕
            </button>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" @click="addItem">+ Добавить позицию</button>
        </fieldset>

        <fieldset>
          <legend>Доставка и скидка</legend>
          <div class="math-form__row">
            <div class="field">
              <label for="mm-fulfillment">Способ получения</label>
              <select id="mm-fulfillment" v-model="form.fulfillmentMethod" class="input">
                <option value="DELIVERY">Доставка</option>
                <option value="PICKUP">Самовывоз</option>
              </select>
            </div>
            <div class="field">
              <label for="mm-distance">Расстояние, км</label>
              <input id="mm-distance" v-model.number="form.distanceKm" type="number" class="input" min="0" step="0.5" />
            </div>
            <div class="field">
              <label for="mm-promo">Промо-скидка, %</label>
              <input id="mm-promo" v-model.number="form.promotionPercent" type="number" class="input" min="0" max="90" step="1" />
            </div>
          </div>
          <div class="math-form__row">
            <div class="field">
              <label for="mm-dbase">База доставки, ₽</label>
              <input id="mm-dbase" v-model.number="form.deliveryBaseRub" type="number" class="input" min="0" step="1" />
            </div>
            <div class="field">
              <label for="mm-perkm">₽ за км</label>
              <input id="mm-perkm" v-model.number="form.perKmRateRub" type="number" class="input" min="0" step="1" />
            </div>
            <div class="field">
              <label for="mm-free">Бесплатно от, ₽ (0 — нет)</label>
              <input id="mm-free" v-model.number="form.freeThresholdRub" type="number" class="input" min="0" step="1" />
            </div>
          </div>
        </fieldset>

        <p v-if="error" class="error-msg" role="alert">{{ error }}</p>

        <button type="submit" class="btn btn--primary" :disabled="loading">
          {{ loading ? 'Вычисляем…' : 'Рассчитать' }}
        </button>
      </form>

      <section v-if="result" class="math-result" aria-labelledby="result-title" aria-live="polite">
        <div class="panel-ink math-result__summary">
          <h2 id="result-title">Результат (модель {{ result.modelVersion }})</h2>
          <dl>
            <div>
              <dt>Сумма позиций</dt>
              <dd>{{ formatPrice(result.subtotalMinor) }}</dd>
            </div>
            <div>
              <dt>Скидка ({{ result.strategy }})</dt>
              <dd>−{{ formatPrice(result.discountMinor) }}</dd>
            </div>
            <div>
              <dt>Доставка</dt>
              <dd>{{ formatPrice(result.deliveryMinor) }}</dd>
            </div>
            <div class="math-result__total">
              <dt>Итого</dt>
              <dd>{{ formatPrice(result.totalMinor) }}</dd>
            </div>
          </dl>
          <details v-if="Object.keys(result.intermediateValues).length > 0">
            <summary>Промежуточные значения</summary>
            <dl class="math-result__intermediate">
              <div v-for="(value, key) in result.intermediateValues" :key="key">
                <dt>{{ key }}</dt>
                <dd>{{ value }}</dd>
              </div>
            </dl>
          </details>
          <ul v-if="result.assumptions.length > 0" class="math-result__assumptions">
            <li v-for="(assumption, i) in result.assumptions" :key="i">{{ assumption }}</li>
          </ul>
        </div>

        <ClientOnly>
          <div v-if="result.charts.length > 0" ref="chartsRoot" class="math-charts">
            <figure v-for="chart in result.charts" :key="chart.id" class="panel-ink math-chart">
              <figcaption>
                <strong>{{ chart.title }}</strong>
                <code class="math-chart__formula">{{ chart.formula }}</code>
              </figcaption>
              <div :data-chart-id="chart.id" class="math-chart__canvas" role="img" :aria-label="chart.title" />
            </figure>
          </div>
        </ClientOnly>
      </section>
    </div>
  </div>
</template>

<style scoped>
.math-page h1 {
  margin-top: 0.5rem;
}

.math-page__lead {
  max-width: 64ch;
}

.math-page__layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem;
  margin-top: 1.5rem;
}

.math-form {
  background: var(--color-paper);
  padding: 1.5rem;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;
  min-inline-size: 0;
}

.math-form fieldset {
  border: 0;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem;
  /* fieldset по умолчанию имеет min-inline-size: min-content — сбрасываем. */
  min-inline-size: 0;
}

.math-form legend {
  font-family: var(--font-display);
  font-weight: 800;
  padding: 0;
}

.math-form__item {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(7rem, 100%), 1fr)) auto;
  gap: 0.75rem;
  align-items: end;
  padding: 0.75rem;
  border: 2px dashed rgb(32 32 39 / 0.3);
  border-radius: 0.9rem;
}

.math-form__row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(10rem, 100%), 1fr));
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
  font-size: 0.9rem;
}

.math-result {
  display: grid;
  gap: 1.5rem;
}

.math-result__summary {
  background: var(--color-cream);
  padding: 1.5rem;
}

.math-result__summary h2 {
  margin: 0 0 0.75rem;
  font-family: var(--font-display);
  font-size: 1.05rem;
  font-weight: 800;
}

.math-result__summary dl {
  margin: 0;
  display: grid;
  gap: 0.4rem;
}

.math-result__summary dl > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.math-result__summary dd {
  margin: 0;
  font-weight: 700;
}

.math-result__total {
  font-family: var(--font-display);
  font-size: 1.1rem;
}

.math-result__intermediate {
  margin-top: 0.5rem;
  font-size: 0.85rem;
}

.math-result__assumptions {
  margin: 0.75rem 0 0;
  padding-left: 1.25rem;
  font-size: 0.85rem;
  opacity: 0.8;
}

.math-charts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr));
  gap: 1.25rem;
}

.math-chart {
  background: var(--color-paper);
  padding: 1rem;
  min-inline-size: 0;
}

.math-chart figcaption {
  display: grid;
  gap: 0.25rem;
  margin-bottom: 0.5rem;
}

.math-chart__formula {
  font-size: 0.8rem;
  background: var(--color-cream);
  padding: 0.25rem 0.5rem;
  border-radius: 0.4rem;
  overflow-x: auto;
  white-space: nowrap;
}

.math-chart__canvas {
  width: 100%;
  height: 260px;
}
</style>
