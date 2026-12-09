import { describe, expect, it } from 'vitest';
import { DomainError } from './domain-error.js';

describe('DomainError', () => {
  it('keeps a stable code and Russian message', () => {
    const error = new DomainError('INVALID_ORDER_TRANSITION');
    expect(error.code).toBe('INVALID_ORDER_TRANSITION');
    expect(error.message).toBe('Это действие недоступно в текущем состоянии заказа.');
  });
});
