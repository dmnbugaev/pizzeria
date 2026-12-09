import { formatRub } from '@anime-pizza/shared';
import type { Money } from '@anime-pizza/contracts';

const MOSCOW_TZ = 'Europe/Moscow';

/** Форматирует цену из копеек: «1 290 ₽». */
export function formatPrice(money: Money | number): string {
  const minor = typeof money === 'number' ? money : money.amountMinor;
  return formatRub(minor, 'ru-RU');
}

const dateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: MOSCOW_TZ,
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: MOSCOW_TZ,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: MOSCOW_TZ,
  hour: '2-digit',
  minute: '2-digit',
});

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

/** «8 декабря, 21:40» — UTC из API отображаем в Europe/Moscow. */
export function formatDateTime(value: string | Date): string {
  return dateTimeFormatter.format(toDate(value));
}

export function formatDate(value: string | Date): string {
  return dateFormatter.format(toDate(value));
}

export function formatTime(value: string | Date): string {
  return timeFormatter.format(toDate(value));
}

/** Русская плюрализация: plural(5, 'пицца', 'пиццы', 'пицц'). */
export function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function formatMinutes(minutes: number): string {
  return `${minutes} ${plural(minutes, 'минута', 'минуты', 'минут')}`;
}

export function formatItemsCount(count: number): string {
  return `${count} ${plural(count, 'позиция', 'позиции', 'позиций')}`;
}
