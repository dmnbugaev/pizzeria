import { describe, expect, it } from 'vitest';
import { formatItemsCount, formatMinutes, formatPrice, plural } from '~/utils/format';

describe('formatPrice', () => {
  // Intl для ru-RU использует неразрывные пробелы — нормализуем для сравнения.
  const plain = (value: string) => value.replace(/ /g, ' ');

  it('форматирует копейки в рубли', () => {
    expect(plain(formatPrice(129000))).toBe('1 290 ₽');
    expect(plain(formatPrice({ amountMinor: 5900, currency: 'RUB' }))).toBe('59 ₽');
    expect(plain(formatPrice(0))).toBe('0 ₽');
  });
});

describe('plural', () => {
  const forms: [string, string, string] = ['позиция', 'позиции', 'позиций'];

  it.each([
    [1, 'позиция'],
    [2, 'позиции'],
    [4, 'позиции'],
    [5, 'позиций'],
    [11, 'позиций'],
    [21, 'позиция'],
    [22, 'позиции'],
    [25, 'позиций'],
    [111, 'позиций'],
  ])('plural(%i) → %s', (count, expected) => {
    expect(plural(count, ...forms)).toBe(expected);
  });
});

describe('formatMinutes / formatItemsCount', () => {
  it('склоняет минуты', () => {
    expect(formatMinutes(1)).toBe('1 минута');
    expect(formatMinutes(3)).toBe('3 минуты');
    expect(formatMinutes(30)).toBe('30 минут');
  });

  it('склоняет позиции', () => {
    expect(formatItemsCount(1)).toBe('1 позиция');
    expect(formatItemsCount(12)).toBe('12 позиций');
  });
});
