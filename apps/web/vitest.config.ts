import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * @vitejs/plugin-vue не объявлен в package.json (зависимости заморожены),
 * но присутствует в pnpm-хранилище как транзитивная зависимость Nuxt
 * и совместим с Vite 7 (peer: ^5–^8). Резолвим его оттуда напрямую.
 */
const require = createRequire(import.meta.url);
const pnpmStore = fileURLToPath(new URL('../../node_modules/.pnpm', import.meta.url));
const pluginVueEntry = require.resolve('@vitejs/plugin-vue', { paths: [pnpmStore] });
const vuePlugin = (await import(pathToFileURL(pluginVueEntry).href)).default as typeof import('@vitejs/plugin-vue').default;

export default defineConfig({
  plugins: [vuePlugin()],
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./app', import.meta.url)),
      '~~': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
    css: false,
  },
});
