<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useAuthStore } from '~/stores/auth';
import { useCartStore } from '~/stores/cart';
import { describeError } from '~/utils/api-error';

useHead({ title: 'Вход — Anime Pizza' });

const auth = useAuthStore();
const cart = useCartStore();
const { announce } = useLiveAnnouncer();

const form = reactive({ email: '', password: '' });
const showPassword = ref(false);
const submitting = ref(false);
const serverError = ref('');

async function submit() {
  if (submitting.value) return;
  submitting.value = true;
  serverError.value = '';
  try {
    await auth.login(form.email, form.password);
    await cart.fetchCart();
    announce('Вы вошли в аккаунт');
    await navigateTo('/account');
  } catch (e) {
    serverError.value = describeError(e);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="auth-page">
    <div class="auth-card panel-ink">
      <MascotAki :size="120" mood="wink" />
      <h1 class="auth-card__title">Вход</h1>
      <p class="auth-card__lead">С возвращением! Аки уже греет печь.</p>

      <p v-if="serverError" class="error-msg auth-card__error" role="alert">{{ serverError }}</p>

      <form method="post" class="auth-form" @submit.prevent="submit">
        <div class="field">
          <label for="login-email">Эл. почта</label>
          <input
            id="login-email"
            v-model="form.email"
            type="email"
            class="input"
            autocomplete="email"
            required
            placeholder="you@example.com"
          />
        </div>

        <div class="field">
          <label for="login-password">Пароль</label>
          <div class="password-row">
            <input
              id="login-password"
              v-model="form.password"
              :type="showPassword ? 'text' : 'password'"
              class="input"
              autocomplete="current-password"
              required
              minlength="8"
            />
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              :aria-pressed="showPassword"
              @click="showPassword = !showPassword"
            >
              {{ showPassword ? 'Скрыть' : 'Показать' }}
            </button>
          </div>
        </div>

        <button type="submit" class="btn btn--primary" :disabled="submitting">
          {{ submitting ? 'Входим…' : 'Войти' }}
        </button>
      </form>

      <p class="auth-card__alt">
        Нет аккаунта? <NuxtLink to="/register">Зарегистрироваться</NuxtLink>
      </p>
    </div>
  </div>
</template>

<style scoped>
.auth-page {
  display: flex;
  justify-content: center;
  padding: 2rem 0;
}

.auth-card {
  width: min(100%, 26rem);
  background: var(--color-paper);
  padding: 2rem;
  display: grid;
  gap: 0.75rem;
  justify-items: center;
}

.auth-card__title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 900;
}

.auth-card__lead {
  margin: 0;
  opacity: 0.8;
  text-align: center;
}

.auth-card__error {
  width: 100%;
}

.auth-form {
  width: 100%;
  display: grid;
  gap: 1rem;
  margin-top: 0.5rem;
}

.field {
  display: grid;
  gap: 0.35rem;
}

.field label {
  font-weight: 700;
}

.password-row {
  display: flex;
  gap: 0.5rem;
  align-items: stretch;
  min-inline-size: 0;
}

.password-row .input {
  flex: 1 1 auto;
  inline-size: 100%;
  min-inline-size: 0;
}

.auth-card__alt {
  margin: 0.5rem 0 0;
  font-size: 0.9rem;
}
</style>
