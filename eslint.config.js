import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';

export default [
  {
    ignores: [
      '**/node_modules/**', '**/dist/**', '**/.nuxt/**', '**/.output/**',
      '**/coverage/**', '**/playwright-report/**', '**/test-results/**',
      '**/.playwright-mcp/**', 'pnpm-lock.yaml',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] },
    },
  },
  {
    files: ['**/*.{ts,vue}'],
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    files: ['**/*.{ts,js,vue}'],
    languageOptions: {
      globals: {
        window: 'readonly', document: 'readonly', localStorage: 'readonly',
        fetch: 'readonly', Response: 'readonly', Request: 'readonly',
        HTMLElement: 'readonly', HTMLInputElement: 'readonly',
        ResizeObserver: 'readonly', IntersectionObserver: 'readonly',
        DOMException: 'readonly', AbortController: 'readonly',
        crypto: 'readonly', console: 'readonly', process: 'readonly',
        setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly',
        clearInterval: 'readonly', requestAnimationFrame: 'readonly',
        NodeJS: 'readonly',
      },
    },
  },
  {
    files: ['**/*.{ts,js,vue}'],
    rules: {
      'no-undef': 'off',
      'no-useless-assignment': 'off',
      'no-irregular-whitespace': 'off',
    },
  },
  {
    files: ['apps/web/app/pages/**/*.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
  },
];
