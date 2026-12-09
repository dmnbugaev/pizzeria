import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import QuantityStepper from '~/components/QuantityStepper.vue';

describe('QuantityStepper', () => {
  it('отображает текущее значение', () => {
    const wrapper = mount(QuantityStepper, { props: { modelValue: 3 } });
    expect(wrapper.get('output').text()).toBe('3');
  });

  it('эмитит увеличение и уменьшение', async () => {
    const wrapper = mount(QuantityStepper, { props: { modelValue: 2 } });
    const buttons = wrapper.findAll('button');

    await buttons[1]!.trigger('click'); // плюс
    await buttons[0]!.trigger('click'); // минус

    expect(wrapper.emitted('update:modelValue')).toEqual([[3], [1]]);
  });

  it('блокирует выход за min/max', () => {
    const wrapper = mount(QuantityStepper, { props: { modelValue: 1, min: 1, max: 3 } });
    const [minus, plus] = wrapper.findAll('button');
    expect(minus!.attributes('disabled')).toBeDefined();
    expect(plus!.attributes('disabled')).toBeUndefined();
  });

  it('на максимуме отключена кнопка «плюс»', () => {
    const wrapper = mount(QuantityStepper, { props: { modelValue: 20, max: 20 } });
    const buttons = wrapper.findAll('button');
    expect(buttons[1]!.attributes('disabled')).toBeDefined();
  });

  it('имеет доступные подписи кнопок', () => {
    const wrapper = mount(QuantityStepper, { props: { modelValue: 1, label: 'Количество пицц' } });
    const [minus, plus] = wrapper.findAll('button');
    expect(minus!.attributes('aria-label')).toContain('уменьшить');
    expect(plus!.attributes('aria-label')).toContain('увеличить');
  });
});
