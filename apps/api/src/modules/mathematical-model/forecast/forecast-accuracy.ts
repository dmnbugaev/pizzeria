import { ForecastAccuracyError } from '../errors.js';

export interface ForecastRecord {
  readonly actual: number;
  readonly forecast: number;
}

export interface ForecastAccuracyReport {
  readonly count: number;
  /** e_i = actual_i - forecast_i */
  readonly errors: readonly number[];
  /** |e_i| */
  readonly absoluteErrors: readonly number[];
  /** MAE = mean(|e_i|) */
  readonly mae: number;
  /** RMSE = sqrt(mean(e_i^2)) */
  readonly rmse: number;
  /** Bias = mean(e_i): > 0 — систематическое занижение прогноза. */
  readonly bias: number;
}

/**
 * Метрики точности прогноза. Чистая функция, детерминированная.
 * Пустой набор данных — доменная ошибка FORECAST_EMPTY_DATASET.
 */
export function computeForecastAccuracy(
  records: readonly ForecastRecord[],
): ForecastAccuracyReport {
  if (records.length === 0) {
    throw new ForecastAccuracyError(
      'FORECAST_EMPTY_DATASET',
      'Нет данных для оценки точности прогноза: набор записей пуст',
    );
  }
  const errors: number[] = [];
  const absoluteErrors: number[] = [];
  let sumError = 0;
  let sumAbsError = 0;
  let sumSquaredError = 0;
  for (const record of records) {
    if (!Number.isFinite(record.actual) || !Number.isFinite(record.forecast)) {
      throw new ForecastAccuracyError(
        'FORECAST_INVALID_VALUE',
        'Фактические и прогнозные значения должны быть конечными числами',
      );
    }
    const error = record.actual - record.forecast;
    const absError = Math.abs(error);
    errors.push(error);
    absoluteErrors.push(absError);
    sumError += error;
    sumAbsError += absError;
    sumSquaredError += error * error;
  }
  const count = records.length;
  return {
    count,
    errors,
    absoluteErrors,
    mae: sumAbsError / count,
    rmse: Math.sqrt(sumSquaredError / count),
    bias: sumError / count,
  };
}
