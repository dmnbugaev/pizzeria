import { EstimationError } from '../errors.js';
import { MATHEMATICAL_MODEL_VERSION, type FulfillmentKind } from '../types.js';

/**
 * Входные компоненты модели времени выполнения заказа:
 * T = T_confirm + T_queue + T_prepare + T_quality + T_pack + T_fulfillment.
 */
export interface EstimationInput {
  /** T_confirm — время подтверждения заказа, минуты. */
  readonly confirmMinutes: number;
  /** Число заказов в очереди перед текущим. */
  readonly queueLength: number;
  /** Среднее время обслуживания одного заказа очереди, минуты. */
  readonly perQueueItemMinutes: number;
  /** T_prepare — суммарная длительность подготовки и выпечки, минуты. */
  readonly prepareMinutes: number;
  /** T_quality — контроль качества, минуты. */
  readonly qualityMinutes: number;
  /** T_pack — упаковка, минуты. */
  readonly packMinutes: number;
  /** Расстояние доставки, км (только DELIVERY). */
  readonly distanceKm?: number;
  /** Средняя скорость курьера, км/ч (только DELIVERY, > 0). */
  readonly courierSpeedKmh?: number;
  /** Ожидание курьера у кухни, минуты. */
  readonly courierWaitMinutes?: number;
  /** Передача заказа курьеру, минуты. */
  readonly handoffMinutes?: number;
  /** Передача заказа клиенту, минуты. */
  readonly customerHandoffMinutes?: number;
}

export interface EstimationResult {
  /** Полное время до получения заказа клиентом, минуты. */
  readonly totalMinutes: number;
  /** Время до готовности заказа на кухне (без T_fulfillment), минуты. */
  readonly kitchenMinutes: number;
  /** T_fulfillment — длительность фазы выдачи/доставки, минуты. */
  readonly fulfillmentMinutes: number;
  readonly strategy: string;
  readonly modelVersion: string;
  readonly components: Record<string, number>;
  readonly assumptions: readonly string[];
}

/** Стратегия оценки времени выполнения (паттерн «Стратегия»). */
export interface FulfillmentEstimationStrategy {
  readonly name: string;
  readonly fulfillmentKind: FulfillmentKind;
  estimate(input: EstimationInput): EstimationResult;
}

/** Резолвер стратегий оценки по способу получения заказа. */
export class FulfillmentEstimationStrategyResolver {
  private readonly strategies = new Map<FulfillmentKind, FulfillmentEstimationStrategy>();

  register(strategy: FulfillmentEstimationStrategy): this {
    this.strategies.set(strategy.fulfillmentKind, strategy);
    return this;
  }

  resolve(kind: FulfillmentKind): FulfillmentEstimationStrategy {
    const strategy = this.strategies.get(kind);
    if (!strategy) {
      throw new EstimationError(
        'STRATEGY_NOT_FOUND',
        `Стратегия оценки времени для способа «${kind}» не зарегистрирована`,
      );
    }
    return strategy;
  }
}

function assertNonNegative(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new EstimationError(
      'INVALID_TIME_COMPONENT',
      `Компонент «${label}» должен быть неотрицательным конечным числом минут`,
    );
  }
  return value;
}

function validateCommon(input: EstimationInput): void {
  assertNonNegative(input.confirmMinutes, 'confirmMinutes');
  assertNonNegative(input.perQueueItemMinutes, 'perQueueItemMinutes');
  assertNonNegative(input.prepareMinutes, 'prepareMinutes');
  assertNonNegative(input.qualityMinutes, 'qualityMinutes');
  assertNonNegative(input.packMinutes, 'packMinutes');
  if (!Number.isSafeInteger(input.queueLength) || input.queueLength < 0) {
    throw new EstimationError(
      'INVALID_TIME_COMPONENT',
      'Длина очереди должна быть неотрицательным целым числом',
    );
  }
}

function kitchenComponents(input: EstimationInput): {
  queueMinutes: number;
  kitchenMinutes: number;
} {
  const queueMinutes = input.queueLength * input.perQueueItemMinutes;
  const kitchenMinutes =
    input.confirmMinutes + queueMinutes + input.prepareMinutes + input.qualityMinutes + input.packMinutes;
  return { queueMinutes, kitchenMinutes };
}

/** Стратегия самовывоза: T_fulfillment = 0, клиент забирает заказ сам. */
export class PickupEstimationStrategy implements FulfillmentEstimationStrategy {
  readonly name = 'pickup-estimation';
  readonly fulfillmentKind: FulfillmentKind = 'PICKUP';

  estimate(input: EstimationInput): EstimationResult {
    validateCommon(input);
    const { queueMinutes, kitchenMinutes } = kitchenComponents(input);
    const assumptions: string[] = ['Самовывоз: фаза доставки отсутствует (T_fulfillment = 0)'];
    return {
      totalMinutes: kitchenMinutes,
      kitchenMinutes,
      fulfillmentMinutes: 0,
      strategy: this.name,
      modelVersion: MATHEMATICAL_MODEL_VERSION,
      components: {
        confirmMinutes: input.confirmMinutes,
        queueMinutes,
        prepareMinutes: input.prepareMinutes,
        qualityMinutes: input.qualityMinutes,
        packMinutes: input.packMinutes,
        fulfillmentMinutes: 0,
      },
      assumptions,
    };
  }
}

/**
 * Стратегия доставки:
 * T_fulfillment = courierWait + handoff + ceil(60 * d / v) + customerHandoff,
 * где d — расстояние (км), v — скорость курьера (км/ч, v > 0).
 */
export class DeliveryEstimationStrategy implements FulfillmentEstimationStrategy {
  readonly name = 'delivery-estimation';
  readonly fulfillmentKind: FulfillmentKind = 'DELIVERY';

  estimate(input: EstimationInput): EstimationResult {
    validateCommon(input);

    const distanceKm = input.distanceKm;
    if (distanceKm === undefined || !Number.isFinite(distanceKm) || distanceKm < 0) {
      throw new EstimationError(
        'INVALID_DISTANCE',
        'Для оценки доставки требуется неотрицательное конечное расстояние в километрах',
      );
    }
    const speed = input.courierSpeedKmh;
    if (speed === undefined || !Number.isFinite(speed) || speed <= 0) {
      throw new EstimationError(
        'INVALID_SPEED',
        'Скорость курьера должна быть положительным конечным числом (км/ч)',
      );
    }
    const courierWait = assertNonNegative(input.courierWaitMinutes ?? 0, 'courierWaitMinutes');
    const handoff = assertNonNegative(input.handoffMinutes ?? 0, 'handoffMinutes');
    const customerHandoff = assertNonNegative(
      input.customerHandoffMinutes ?? 0,
      'customerHandoffMinutes',
    );

    const { queueMinutes, kitchenMinutes } = kitchenComponents(input);
    const travelMinutes = Math.ceil((60 * distanceKm) / speed);
    const fulfillmentMinutes = courierWait + handoff + travelMinutes + customerHandoff;

    const assumptions: string[] = [
      `Время в пути округлено вверх: ceil(60 * ${distanceKm} / ${speed}) = ${travelMinutes} мин.`,
    ];
    if (distanceKm === 0) {
      assumptions.push('Расстояние 0 км: время в пути равно нулю');
    }

    return {
      totalMinutes: kitchenMinutes + fulfillmentMinutes,
      kitchenMinutes,
      fulfillmentMinutes,
      strategy: this.name,
      modelVersion: MATHEMATICAL_MODEL_VERSION,
      components: {
        confirmMinutes: input.confirmMinutes,
        queueMinutes,
        prepareMinutes: input.prepareMinutes,
        qualityMinutes: input.qualityMinutes,
        packMinutes: input.packMinutes,
        courierWaitMinutes: courierWait,
        handoffMinutes: handoff,
        travelMinutes,
        customerHandoffMinutes: customerHandoff,
        fulfillmentMinutes,
      },
      assumptions,
    };
  }
}

/** Резолвер по умолчанию с обеими стратегиями. */
export function createDefaultEstimationResolver(): FulfillmentEstimationStrategyResolver {
  return new FulfillmentEstimationStrategyResolver()
    .register(new PickupEstimationStrategy())
    .register(new DeliveryEstimationStrategy());
}
