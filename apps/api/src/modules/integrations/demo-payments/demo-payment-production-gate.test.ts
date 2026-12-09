import { describe, expect, it } from 'vitest';
import {
  assertDemoPaymentsAllowed,
  DemoPaymentsNotAllowedError,
  isDemoSimulationAllowed,
} from './demo-payment-production-gate.js';

describe('DemoPay production gate', () => {
  it('production без ALLOW_DEMO_PAYMENTS → fail-fast', () => {
    expect(() => assertDemoPaymentsAllowed({ NODE_ENV: 'production' })).toThrow(
      DemoPaymentsNotAllowedError,
    );
    expect(() =>
      assertDemoPaymentsAllowed({ NODE_ENV: 'production', ALLOW_DEMO_PAYMENTS: 'false' }),
    ).toThrow(DemoPaymentsNotAllowedError);
  });

  it('production с явным ALLOW_DEMO_PAYMENTS=true допускается', () => {
    expect(() =>
      assertDemoPaymentsAllowed({ NODE_ENV: 'production', ALLOW_DEMO_PAYMENTS: 'true' }),
    ).not.toThrow();
  });

  it('вне production ограничений нет', () => {
    expect(() => assertDemoPaymentsAllowed({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertDemoPaymentsAllowed({ NODE_ENV: 'test' })).not.toThrow();
    expect(() => assertDemoPaymentsAllowed({})).not.toThrow();
  });

  it('simulateFailure запрещён в production безусловно', () => {
    expect(isDemoSimulationAllowed({ NODE_ENV: 'production', ALLOW_DEMO_PAYMENTS: 'true' })).toBe(false);
    expect(isDemoSimulationAllowed({ NODE_ENV: 'test' })).toBe(true);
    expect(isDemoSimulationAllowed({})).toBe(true);
  });
});
