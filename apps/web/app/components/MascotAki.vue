<script setup lang="ts">
withDefaults(
  defineProps<{
    /** Размер в px (ширина = высоте). */
    size?: number;
    /** Эмоция маскота. */
    mood?: 'happy' | 'wink' | 'cooking';
  }>(),
  { size: 160, mood: 'happy' },
);
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 200 200"
    role="img"
    aria-label="Аки — лиса-повар, маскот Anime Pizza"
    class="mascot-aki"
  >
    <!-- Уши -->
    <path d="M52 62 38 18l42 22Z" fill="#E8863B" stroke="#202027" stroke-width="4" stroke-linejoin="round" />
    <path d="M148 62l14-44-42 22Z" fill="#E8863B" stroke="#202027" stroke-width="4" stroke-linejoin="round" />
    <path d="M55 50 48 30l24 13Z" fill="#F7A8B8" />
    <path d="M145 50l7-20-24 13Z" fill="#F7A8B8" />
    <!-- Колпак повара -->
    <path d="M66 44c-8-14 4-26 16-20 2-12 20-14 26-4 10-6 24 2 22 14 8 4 6 16-4 18l-60 4c-8-2-8-8 0-12Z" fill="#FFFDF8" stroke="#202027" stroke-width="4" stroke-linejoin="round" />
    <!-- Голова -->
    <path d="M50 90c0-26 22-42 50-42s50 16 50 42c0 30-20 52-50 52S50 120 50 90Z" fill="#F09A4A" stroke="#202027" stroke-width="4" />
    <!-- Мордочка -->
    <path d="M66 106c0 22 14 38 34 38s34-16 34-38c-10-6-22-8-34-8s-24 2-34 8Z" fill="#FFF4E6" />
    <!-- Глаза -->
    <template v-if="mood === 'wink'">
      <circle cx="78" cy="92" r="5.5" fill="#202027" />
      <path d="M114 92q8-6 14 0" fill="none" stroke="#202027" stroke-width="4" stroke-linecap="round" />
    </template>
    <template v-else-if="mood === 'cooking'">
      <path d="M70 92q8-8 16 0" fill="none" stroke="#202027" stroke-width="4" stroke-linecap="round" />
      <path d="M114 92q8-8 16 0" fill="none" stroke="#202027" stroke-width="4" stroke-linecap="round" />
    </template>
    <template v-else>
      <circle cx="78" cy="92" r="5.5" fill="#202027" />
      <circle cx="122" cy="92" r="5.5" fill="#202027" />
      <circle cx="80" cy="90" r="1.8" fill="#FFFDF8" />
      <circle cx="124" cy="90" r="1.8" fill="#FFFDF8" />
    </template>
    <!-- Брови -->
    <path d="M70 80q8-5 16-2" fill="none" stroke="#202027" stroke-width="3.5" stroke-linecap="round" />
    <path d="M114 78q8-3 16 2" fill="none" stroke="#202027" stroke-width="3.5" stroke-linecap="round" />
    <!-- Нос и рот -->
    <path d="M95 112h10l-5 7Z" fill="#202027" stroke="#202027" stroke-width="2" stroke-linejoin="round" />
    <path d="M100 119q0 6-8 8m8-8q0 6 8 8" fill="none" stroke="#202027" stroke-width="3.5" stroke-linecap="round" />
    <!-- Румянец -->
    <ellipse cx="66" cy="112" rx="7" ry="4.5" fill="#F7A8B8" opacity="0.85" />
    <ellipse cx="134" cy="112" rx="7" ry="4.5" fill="#F7A8B8" opacity="0.85" />
    <!-- Хвост с пиццей -->
    <path d="M150 150c18 2 30-8 28-24-2-14-16-20-26-14" fill="#E8863B" stroke="#202027" stroke-width="4" stroke-linecap="round" />
    <path d="M178 126c2 8-2 16-10 20" fill="#FFF4E6" stroke="#202027" stroke-width="4" stroke-linecap="round" />
    <g transform="translate(20 138) rotate(-12)">
      <circle cx="22" cy="22" r="21" fill="#FFC857" stroke="#202027" stroke-width="3.5" />
      <circle cx="22" cy="22" r="15" fill="#FFF4E6" />
      <circle cx="17" cy="18" r="3.4" fill="#E63946" />
      <circle cx="27" cy="22" r="3.4" fill="#E63946" />
      <circle cx="20" cy="28" r="3.4" fill="#E63946" />
    </g>
  </svg>
</template>

<style scoped>
.mascot-aki {
  display: block;
}
</style>
