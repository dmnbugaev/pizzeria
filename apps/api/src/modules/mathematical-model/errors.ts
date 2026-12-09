/**
 * Доменные ошибки математического ядра Anime Pizza.
 * Все сообщения — на русском языке, коды — стабильные строки для API-слоя.
 */
export type MathematicalModelErrorCode =
  | 'EMPTY_CART'
  | 'INVALID_QUANTITY'
  | 'INVALID_PRICE'
  | 'INVALID_COEFFICIENT'
  | 'INVALID_DISTANCE'
  | 'INVALID_SPEED'
  | 'UNSUPPORTED_PROMOTION'
  | 'STRATEGY_NOT_FOUND'
  | 'ZONE_DISTANCE_INVALID'
  | 'ZONE_NOT_FOUND'
  | 'ZONE_INACTIVE'
  | 'ZONE_DUPLICATE'
  | 'NO_AVAILABLE_RESOURCE'
  | 'INVALID_RESOURCE'
  | 'INVALID_DURATION'
  | 'FORECAST_EMPTY_DATASET'
  | 'FORECAST_INVALID_VALUE'
  | 'VERSION_ALREADY_REGISTERED'
  | 'VERSION_NOT_FOUND'
  | 'EMPTY_PARAMETER_SWEEP'
  | 'INVALID_TIME_COMPONENT';

export class MathematicalModelError extends Error {
  readonly code: MathematicalModelErrorCode;

  constructor(code: MathematicalModelErrorCode, message: string) {
    super(message);
    this.name = 'MathematicalModelError';
    this.code = code;
  }
}

export class PricingError extends MathematicalModelError {
  constructor(code: MathematicalModelErrorCode, message: string) {
    super(code, message);
    this.name = 'PricingError';
  }
}

export class DeliveryZoneError extends MathematicalModelError {
  constructor(code: MathematicalModelErrorCode, message: string) {
    super(code, message);
    this.name = 'DeliveryZoneError';
  }
}

export class SchedulingError extends MathematicalModelError {
  constructor(code: MathematicalModelErrorCode, message: string) {
    super(code, message);
    this.name = 'SchedulingError';
  }
}

export class EstimationError extends MathematicalModelError {
  constructor(code: MathematicalModelErrorCode, message: string) {
    super(code, message);
    this.name = 'EstimationError';
  }
}

export class ForecastAccuracyError extends MathematicalModelError {
  constructor(code: MathematicalModelErrorCode, message: string) {
    super(code, message);
    this.name = 'ForecastAccuracyError';
  }
}

export class ConfigurationRegistryError extends MathematicalModelError {
  constructor(code: MathematicalModelErrorCode, message: string) {
    super(code, message);
    this.name = 'ConfigurationRegistryError';
  }
}

export class SimulationError extends MathematicalModelError {
  constructor(code: MathematicalModelErrorCode, message: string) {
    super(code, message);
    this.name = 'SimulationError';
  }
}
