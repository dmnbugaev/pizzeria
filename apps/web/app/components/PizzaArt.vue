<script setup lang="ts">
import { computed } from 'vue';

/**
 * Параметрическая SVG-иллюстрация пиццы.
 * variant — именованная вариация топпингов; неизвестные строки
 * детерминированно сводятся к одному из вариантов по хэшу.
 */

type ToppingShape =
  | { kind: 'circle'; x: number; y: number; r: number; fill: string; stroke?: string }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; rot: number; fill: string; rx?: number }
  | { kind: 'leaf'; x: number; y: number; rot: number; fill: string }
  | { kind: 'ring'; x: number; y: number; r: number; stroke: string };

interface VariantDef {
  sauce: string;
  cheese: string;
  toppings: ToppingShape[];
}

const props = withDefaults(
  defineProps<{
    variant?: string;
    size?: number;
    decorative?: boolean;
    label?: string;
  }>(),
  { variant: 'margherita', size: 160, decorative: true, label: '' },
);

const VARIANTS: Record<string, VariantDef> = {
  margherita: {
    sauce: '#E63946',
    cheese: '#FFE9B8',
    toppings: [
      { kind: 'circle', x: 70, y: 62, r: 11, fill: '#E63946', stroke: '#202027' },
      { kind: 'circle', x: 126, y: 84, r: 11, fill: '#E63946', stroke: '#202027' },
      { kind: 'circle', x: 88, y: 128, r: 11, fill: '#E63946', stroke: '#202027' },
      { kind: 'circle', x: 132, y: 134, r: 8, fill: '#FFFDF8', stroke: '#202027' },
      { kind: 'circle', x: 62, y: 102, r: 8, fill: '#FFFDF8', stroke: '#202027' },
      { kind: 'leaf', x: 100, y: 92, rot: 20, fill: '#4C9A2A' },
      { kind: 'leaf', x: 116, y: 118, rot: -40, fill: '#4C9A2A' },
      { kind: 'leaf', x: 84, y: 82, rot: 100, fill: '#4C9A2A' },
    ],
  },
  pepperoni: {
    sauce: '#D62839',
    cheese: '#FFDF9E',
    toppings: [
      { kind: 'circle', x: 66, y: 70, r: 12, fill: '#C1121F', stroke: '#202027' },
      { kind: 'circle', x: 120, y: 60, r: 12, fill: '#C1121F', stroke: '#202027' },
      { kind: 'circle', x: 140, y: 108, r: 12, fill: '#C1121F', stroke: '#202027' },
      { kind: 'circle', x: 96, y: 100, r: 12, fill: '#C1121F', stroke: '#202027' },
      { kind: 'circle', x: 70, y: 130, r: 12, fill: '#C1121F', stroke: '#202027' },
      { kind: 'circle', x: 118, y: 140, r: 12, fill: '#C1121F', stroke: '#202027' },
      { kind: 'circle', x: 96, y: 100, r: 4, fill: '#8C0E18' },
      { kind: 'circle', x: 120, y: 60, r: 4, fill: '#8C0E18' },
      { kind: 'circle', x: 70, y: 130, r: 4, fill: '#8C0E18' },
    ],
  },
  neptune: {
    sauce: '#E63946',
    cheese: '#FFF1C9',
    toppings: [
      { kind: 'ring', x: 72, y: 72, r: 9, stroke: '#F7A8B8' },
      { kind: 'ring', x: 126, y: 70, r: 9, stroke: '#F7A8B8' },
      { kind: 'ring', x: 100, y: 122, r: 9, stroke: '#F7A8B8' },
      { kind: 'ring', x: 132, y: 128, r: 7, stroke: '#F7A8B8' },
      { kind: 'leaf', x: 74, y: 120, rot: 30, fill: '#2A9D8F' },
      { kind: 'leaf', x: 118, y: 96, rot: -60, fill: '#2A9D8F' },
      { kind: 'leaf', x: 92, y: 66, rot: 140, fill: '#2A9D8F' },
      { kind: 'circle', x: 136, y: 96, r: 6, fill: '#F4A261', stroke: '#202027' },
    ],
  },
  vegan: {
    sauce: '#E63946',
    cheese: '#FFF6D9',
    toppings: [
      { kind: 'circle', x: 66, y: 66, r: 8, fill: '#4C9A2A', stroke: '#202027' },
      { kind: 'circle', x: 132, y: 74, r: 8, fill: '#4C9A2A', stroke: '#202027' },
      { kind: 'circle', x: 94, y: 132, r: 8, fill: '#4C9A2A', stroke: '#202027' },
      { kind: 'circle', x: 104, y: 90, r: 10, fill: '#E63946', stroke: '#202027' },
      { kind: 'circle', x: 66, y: 118, r: 10, fill: '#E63946', stroke: '#202027' },
      { kind: 'circle', x: 134, y: 122, r: 10, fill: '#E63946', stroke: '#202027' },
      { kind: 'leaf', x: 100, y: 110, rot: 70, fill: '#2A9D8F' },
      { kind: 'leaf', x: 84, y: 96, rot: -20, fill: '#2A9D8F' },
    ],
  },
  meat: {
    sauce: '#D62839',
    cheese: '#FFDF9E',
    toppings: [
      { kind: 'rect', x: 60, y: 62, w: 22, h: 12, rot: 20, fill: '#9C6644', rx: 4 },
      { kind: 'rect', x: 118, y: 60, w: 22, h: 12, rot: -30, fill: '#9C6644', rx: 4 },
      { kind: 'rect', x: 88, y: 116, w: 22, h: 12, rot: 60, fill: '#9C6644', rx: 4 },
      { kind: 'rect', x: 122, y: 126, w: 22, h: 12, rot: -10, fill: '#9C6644', rx: 4 },
      { kind: 'circle', x: 78, y: 96, r: 9, fill: '#B08968', stroke: '#202027' },
      { kind: 'circle', x: 128, y: 96, r: 9, fill: '#B08968', stroke: '#202027' },
      { kind: 'circle', x: 98, y: 68, r: 9, fill: '#B08968', stroke: '#202027' },
    ],
  },
  cheese: {
    sauce: '#F4A261',
    cheese: '#FFE9B8',
    toppings: [
      { kind: 'circle', x: 70, y: 70, r: 10, fill: '#FFFDF8', stroke: '#202027' },
      { kind: 'circle', x: 128, y: 76, r: 10, fill: '#FFFDF8', stroke: '#202027' },
      { kind: 'circle', x: 96, y: 124, r: 10, fill: '#FFFDF8', stroke: '#202027' },
      { kind: 'circle', x: 136, y: 126, r: 8, fill: '#FFD166', stroke: '#202027' },
      { kind: 'circle', x: 62, y: 112, r: 8, fill: '#FFD166', stroke: '#202027' },
      { kind: 'circle', x: 104, y: 84, r: 8, fill: '#FFD166', stroke: '#202027' },
    ],
  },
  mushroom: {
    sauce: '#E63946',
    cheese: '#FFF1C9',
    toppings: [
      { kind: 'circle', x: 68, y: 70, r: 10, fill: '#EDE0D4', stroke: '#202027' },
      { kind: 'circle', x: 126, y: 66, r: 10, fill: '#EDE0D4', stroke: '#202027' },
      { kind: 'circle', x: 100, y: 120, r: 10, fill: '#EDE0D4', stroke: '#202027' },
      { kind: 'rect', x: 64, y: 78, w: 8, h: 10, rot: 0, fill: '#DDBEA9', rx: 2 },
      { kind: 'rect', x: 122, y: 74, w: 8, h: 10, rot: 0, fill: '#DDBEA9', rx: 2 },
      { kind: 'rect', x: 96, y: 128, w: 8, h: 10, rot: 0, fill: '#DDBEA9', rx: 2 },
      { kind: 'leaf', x: 120, y: 110, rot: 45, fill: '#4C9A2A' },
      { kind: 'leaf', x: 82, y: 104, rot: -75, fill: '#4C9A2A' },
    ],
  },
  hawaii: {
    sauce: '#E63946',
    cheese: '#FFDF9E',
    toppings: [
      { kind: 'rect', x: 62, y: 64, w: 16, h: 12, rot: 15, fill: '#FFD166', rx: 3 },
      { kind: 'rect', x: 120, y: 62, w: 16, h: 12, rot: -25, fill: '#FFD166', rx: 3 },
      { kind: 'rect', x: 92, y: 122, w: 16, h: 12, rot: 40, fill: '#FFD166', rx: 3 },
      { kind: 'rect', x: 126, y: 120, w: 16, h: 12, rot: -5, fill: '#FFD166', rx: 3 },
      { kind: 'rect', x: 86, y: 82, w: 18, h: 12, rot: -15, fill: '#F7A8B8', rx: 3 },
      { kind: 'rect', x: 112, y: 96, w: 18, h: 12, rot: 30, fill: '#F7A8B8', rx: 3 },
      { kind: 'rect', x: 66, y: 116, w: 18, h: 12, rot: 55, fill: '#F7A8B8', rx: 3 },
    ],
  },
};

const VARIANT_NAMES = Object.keys(VARIANTS);

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

const definition = computed<VariantDef>(() => {
  const direct = VARIANTS[props.variant];
  if (direct) return direct;
  const fallback = VARIANT_NAMES[hashString(props.variant) % VARIANT_NAMES.length] ?? 'margherita';
  return VARIANTS[fallback] as VariantDef;
});
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 200 200"
    :role="decorative ? undefined : 'img'"
    :aria-hidden="decorative ? 'true' : undefined"
    :aria-label="decorative ? undefined : label || `Пицца ${variant}`"
    class="pizza-art"
  >
    <!-- корка -->
    <circle cx="100" cy="100" r="96" fill="#FFC857" stroke="#202027" stroke-width="5" />
    <circle cx="100" cy="100" r="96" fill="none" stroke="#E0A32E" stroke-width="2" stroke-dasharray="4 10" opacity="0.7" />
    <!-- соус -->
    <circle cx="100" cy="100" r="80" :fill="definition.sauce" stroke="#202027" stroke-width="3" />
    <!-- сыр -->
    <circle cx="100" cy="100" r="72" :fill="definition.cheese" />
    <path
      d="M40 96 q6 14 -4 22 M160 92 q-8 16 2 26 M96 168 q14 6 26 -2"
      :stroke="definition.cheese"
      stroke-width="10"
      stroke-linecap="round"
      fill="none"
    />
    <!-- топпинги -->
    <template v-for="(t, i) in definition.toppings" :key="i">
      <circle
        v-if="t.kind === 'circle'"
        :cx="t.x"
        :cy="t.y"
        :r="t.r"
        :fill="t.fill"
        :stroke="t.stroke ?? 'none'"
        :stroke-width="t.stroke ? 2.5 : 0"
      />
      <rect
        v-else-if="t.kind === 'rect'"
        :x="t.x"
        :y="t.y"
        :width="t.w"
        :height="t.h"
        :rx="t.rx ?? 0"
        :fill="t.fill"
        stroke="#202027"
        stroke-width="2.5"
        :transform="`rotate(${t.rot} ${t.x + t.w / 2} ${t.y + t.h / 2})`"
      />
      <path
        v-else-if="t.kind === 'leaf'"
        d="M0 -10 Q9 -4 0 10 Q-9 -4 0 -10 Z"
        :fill="t.fill"
        stroke="#202027"
        stroke-width="2"
        :transform="`translate(${t.x} ${t.y}) rotate(${t.rot})`"
      />
      <circle
        v-else
        :cx="t.x"
        :cy="t.y"
        :r="t.r"
        fill="none"
        :stroke="t.stroke"
        stroke-width="5"
      />
    </template>
    <!-- блик -->
    <ellipse cx="72" cy="56" rx="26" ry="12" fill="#FFFDF8" opacity="0.35" transform="rotate(-24 72 56)" />
  </svg>
</template>

<style scoped>
.pizza-art {
  display: block;
  flex-shrink: 0;
  /* SVG масштабируется по viewBox: не шире доступного контейнера. */
  max-inline-size: 100%;
  block-size: auto;
}
</style>
