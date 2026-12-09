<script setup lang="ts">
import { computed } from 'vue';

/**
 * Декоративный манга-всплеск: лучи скорости + полутоновые точки.
 * Всегда aria-hidden — чисто визуальный акцент.
 */
const props = withDefaults(
  defineProps<{
    /** Угол, из которого исходят лучи */
    corner?: 'tl' | 'tr' | 'bl' | 'br';
    /** Количество лучей */
    rays?: number;
  }>(),
  { corner: 'tr', rays: 9 },
);

const rayLines = computed(() => {
  const lines: { x2: number; y2: number }[] = [];
  const total = Math.max(3, props.rays);
  for (let i = 0; i < total; i += 1) {
    const angle = (i / (total - 1)) * 90;
    const rad = (angle * Math.PI) / 180;
    lines.push({ x2: Math.cos(rad) * 100, y2: Math.sin(rad) * 100 });
  }
  return lines;
});

const cornerTransform = computed(() => {
  switch (props.corner) {
    case 'tl':
      return 'translate(0 0)';
    case 'tr':
      return 'translate(100 0) scale(-1 1)';
    case 'bl':
      return 'translate(0 100) scale(1 -1)';
    default:
      return 'translate(100 100) scale(-1 -1)';
  }
});
</script>

<template>
  <svg viewBox="0 0 100 100" class="manga-burst" aria-hidden="true" focusable="false">
    <g :transform="cornerTransform">
      <line
        v-for="(ray, i) in rayLines"
        :key="i"
        x1="18"
        y1="0"
        :x2="ray.x2"
        :y2="ray.y2"
        stroke="currentColor"
        :stroke-width="i % 2 === 0 ? 2.4 : 1.2"
        stroke-linecap="round"
        transform="rotate(0)"
        :opacity="0.9 - i * 0.05"
      />
      <circle cx="34" cy="22" r="3" fill="currentColor" />
      <circle cx="50" cy="14" r="2.2" fill="currentColor" />
      <circle cx="26" cy="40" r="2.6" fill="currentColor" />
      <circle cx="46" cy="38" r="1.8" fill="currentColor" />
      <circle cx="62" cy="26" r="2.4" fill="currentColor" />
    </g>
  </svg>
</template>

<style scoped>
.manga-burst {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
