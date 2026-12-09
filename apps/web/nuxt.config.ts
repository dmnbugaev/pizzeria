import tailwindcss from '@tailwindcss/vite';

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: true,
  modules: ['@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  vite: {
    // @tailwindcss/vite типизирован под Vite 7, а Nuxt 4.7 использует rolldown-vite (Vite 8):
    // типы Plugin несовместимы, а пакет 'vite' не является прямой зависимостью web-приложения.
    // В рантайме конфликта нет — сужаем тип плагина.
    plugins: [tailwindcss() as never],
  },
  runtimeConfig: {
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE || 'http://localhost:3001/api',
    },
  },
  routeRules: {
    '/**': {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      },
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'Anime Pizza — неоновая пиццерия',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content:
            'Anime Pizza — пиццерия с неоновым характером Токио. Авторская пицца, расчёт стоимости и прогноз времени заказа.',
        },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  typescript: {
    strict: true,
  },
});
