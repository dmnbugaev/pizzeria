export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function assertMinorUnits(value: number, field = 'amount'): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new MoneyError(`${field} must be a non-negative safe integer`);
  }
  return value;
}

export function addMinorUnits(...values: number[]): number {
  return values.reduce((total, value) => {
    assertMinorUnits(value);
    const result = total + value;
    if (!Number.isSafeInteger(result)) {
      throw new MoneyError('Money total exceeds the safe integer range');
    }
    return result;
  }, 0);
}

export function multiplyMinorUnits(amount: number, quantity: number): number {
  assertMinorUnits(amount);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new MoneyError('quantity must be a positive safe integer');
  }
  const result = amount * quantity;
  if (!Number.isSafeInteger(result)) {
    throw new MoneyError('Money total exceeds the safe integer range');
  }
  return result;
}

export function multiplyCoefficient(amount: number, coefficient: number): number {
  assertMinorUnits(amount);
  if (!Number.isFinite(coefficient) || coefficient < 0) {
    throw new MoneyError('coefficient must be a non-negative finite number');
  }
  return Math.round(amount * coefficient);
}

export function percentageOfMinorUnits(amount: number, rate: number): number {
  assertMinorUnits(amount);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new MoneyError('rate must be between 0 and 1');
  }
  return Math.min(amount, Math.round(amount * rate));
}

export function formatRub(amountMinor: number, locale = 'ru-RU'): string {
  assertMinorUnits(amountMinor);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}
