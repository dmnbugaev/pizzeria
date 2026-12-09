/**
 * Production gate демонстрационного платёжного провайдера «DemoPay».
 *
 * DemoPay — учебный адаптер без реального эквайринга. В production он
 * допустим только при явном согласии оператора (ALLOW_DEMO_PAYMENTS=true),
 * иначе приложение обязано упасть при старте (fail-fast), а не молча
 * принимать «демо-деньги». Тестовый хук simulateFailure запрещён
 * в production безусловно.
 */

export class DemoPaymentsNotAllowedError extends Error {
  constructor() {
    super(
      'DemoPay payment gateway must not run in production without explicit ' +
        'ALLOW_DEMO_PAYMENTS=true. Refusing to start.',
    );
    this.name = 'DemoPaymentsNotAllowedError';
  }
}

export interface DemoPaymentsEnv {
  readonly NODE_ENV?: string | undefined;
  readonly ALLOW_DEMO_PAYMENTS?: string | undefined;
}

/** Fail-fast проверка: вызывается при сборке платёжного модуля. */
export function assertDemoPaymentsAllowed(env: DemoPaymentsEnv = process.env): void {
  if (env.NODE_ENV === 'production' && env.ALLOW_DEMO_PAYMENTS !== 'true') {
    throw new DemoPaymentsNotAllowedError();
  }
}

/** Тестовый хук simulateFailure доступен только вне production. */
export function isDemoSimulationAllowed(env: DemoPaymentsEnv = process.env): boolean {
  return env.NODE_ENV !== 'production';
}
