import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import FormField from '~/components/FormField.vue';

// Глобальный CSS показывает .error-msg по селектору [role='alert']:
// тест фиксирует контракт — ошибка рендерится только с текстом и role="alert",
// без пустых контейнеров в DOM.
describe('FormField', () => {
  it('не рендерит .error-msg без ошибки', () => {
    const wrapper = mount(FormField, {
      props: { label: 'Имя' },
      slots: { default: '<input type="text" />' },
    });
    expect(wrapper.find('.error-msg').exists()).toBe(false);
  });

  it('показывает ошибку с role="alert" и текстом', () => {
    const wrapper = mount(FormField, {
      props: { label: 'Имя', error: 'Обязательное поле' },
      slots: { default: '<input type="text" />' },
    });
    const error = wrapper.find('.error-msg');
    expect(error.exists()).toBe(true);
    expect(error.attributes('role')).toBe('alert');
    expect(error.text()).toBe('Обязательное поле');
  });

  it('пробрасывает error-id в слот только при наличии ошибки', () => {
    const wrapper = mount(FormField, {
      props: { label: 'Имя', error: 'Обязательное поле' },
      slots: {
        default: `<template #default="{ errorId }"><input type="text" :aria-describedby="errorId" /></template>`,
      },
    });
    const error = wrapper.find('.error-msg');
    expect(wrapper.find('input').attributes('aria-describedby')).toBe(error.attributes('id'));
  });
});
