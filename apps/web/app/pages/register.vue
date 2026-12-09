<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useAuthStore } from '~/stores/auth';
import { describeError } from '~/utils/api-error';

useHead({ title: 'Регистрация — Anime Pizza' });

const auth = useAuthStore();
const { announce } = useLiveAnnouncer();

const form = reactive({ name: '', email: '', phone: '', password: '' });
const showPassword = ref(false);
const submitting = ref(false);
const serverError = ref('');

async function submit() {
  if (submitting.value) return;
  submitting.value = true;
  serverError.value = '';
  try {
    await auth.register({
      name: form.name,
      email: form.email,
      phone: form.phone,
      password: form.password,
    });
    announce('Аккаунт создан, добро пожаловать!');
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
      <MascotAki :size="120" mood="happy" />
      <h1 class="auth-card__title">Регистрация</h1>
      <p class="auth-card__lead">Присоединяйтесь к команде Аки — история заказов и быстрый чекаут ждут.</p>

      <p v-if="serverError" class="error-msg auth-card__error" role="alert">{{ serverError }}</p>

      <form method="post" class="auth-form" @submit.prevent="submit">
        <div class="field">
          <label for="reg-name">Имя</label>
          <input id="reg-name" v-model="form.name" type="text" class="input" autocomplete="name" required minlength="2" />
        </div>

        <div class="field">
          <label for="reg-email">Эл. почта</label>
          <input
            id="reg-email"
            v-model="form.email"
            type="email"
            class="input"
            autocomplete="email"
            required
            placeholder="you@example.com"
          />
        </div>

        <div class="field">
          <label for="reg-phone">Телефон</label>
          <p id="reg-phone-hint" class="field__hint">Формат: +7 и 10 цифр, например +79001234567</p>
          <input
            id="reg-phone"
            v-model="form.phone"
            type="tel"
            class="input"
            autocomplete="tel"
            required
            pattern="^\+7\d{10}$"
            aria-describedby="reg-phone-hint"
            placeholder="+79001234567"
          />
        </div>

        <div class="field">
          <label for="reg-password">Пароль</label>
          <p id="reg-password-hint" class="field__hint">Минимум 8 символов</p>
          <div class="password-row">
            <input
              id="reg-password"
              v-model="form.password"
              :type="showPassword ? 'text' : 'password'"
              class="input"
              autocomplete="new-password"
              required
              minlength="8"
              aria-describedby="reg-password-hint"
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
          {{ submitting ? 'Создаём…' : 'Создать аккаунт' }}
        </button>
      </form>

      <p class="auth-card__alt">
        Уже есть аккаунт? <NuxtLink to="/login">Войти</NuxtLink>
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

.field__hint {
  margin: 0;
  font-size: 0.85rem;
  opacity: 0.75;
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
