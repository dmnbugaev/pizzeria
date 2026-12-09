<script setup lang="ts">
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });
</script>

<template>
  <span class="logo" :class="{ 'logo--compact': compact }">
    <svg
      class="logo__mark"
      viewBox="0 0 64 64"
      :width="compact ? 34 : 44"
      :height="compact ? 34 : 44"
      role="img"
      aria-label="Логотип Anime Pizza: кусок пиццы-неон"
    >
      <circle cx="32" cy="32" r="29" fill="#FFC857" stroke="#202027" stroke-width="3.5" />
      <circle cx="32" cy="32" r="23" fill="#FFF4E6" />
      <path d="M32 9a23 23 0 0 1 19.9 11.5L32 32Z" fill="#E63946" />
      <path d="M32 9a23 23 0 0 1 19.9 11.5" fill="none" stroke="#202027" stroke-width="3" stroke-linecap="round" />
      <path d="M51.9 20.5 32 32 32 9" fill="none" stroke="#202027" stroke-width="2.5" stroke-linejoin="round" />
      <circle cx="39.5" cy="19.5" r="3" fill="#FFF4E6" stroke="#202027" stroke-width="1.6" />
      <circle cx="33.5" cy="14.5" r="2.6" fill="#FFF4E6" stroke="#202027" stroke-width="1.6" />
      <circle cx="45.5" cy="25" r="2.6" fill="#FFF4E6" stroke="#202027" stroke-width="1.6" />
      <path d="M14 46c4 5 10 8 18 8" fill="none" stroke="#202027" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 7" />
    </svg>
    <span v-if="!compact" class="logo__text">
      <span class="logo__word">Anime</span>
      <span class="logo__word logo__word--accent">Pizza</span>
    </span>
  </span>
</template>

<style scoped>
.logo {
  display: inline-flex;
  align-items: center;
  gap: 0.625rem;
}

.logo__text {
  font-family: var(--font-display);
  font-weight: 900;
  font-size: 1.25rem;
  line-height: 1;
  display: flex;
  flex-direction: column;
  letter-spacing: 0.01em;
}

.logo__word--accent {
  color: var(--color-primary);
}
</style>
