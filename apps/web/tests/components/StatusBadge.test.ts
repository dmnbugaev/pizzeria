import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import StatusBadge from '~/components/StatusBadge.vue';

describe('StatusBadge', () => {
  it('показывает русское название статуса заказа', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'COOKING' } });
    expect(wrapper.text()).toBe('Готовится');
  });

  it('показывает русское название статуса оплаты', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'PAID', kind: 'payment' } });
    expect(wrapper.text()).toBe('Оплачен');
  });

  it('неизвестный статус отображается как есть', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'WEIRD' as never } });
    expect(wrapper.text()).toBe('WEIRD');
  });
});
