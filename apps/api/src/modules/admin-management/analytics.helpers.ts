import {
  computeForecastAccuracy,
  type ForecastAccuracyReport,
  type ForecastRecord,
} from '../mathematical-model/forecast/forecast-accuracy.js';

/** Пара моментов времени для расчёта длительности. */
export interface DurationPair {
  readonly start: Date | null;
  readonly end: Date | null;
}

/**
 * Средняя длительность в минутах по парам «начало → конец».
 * Пропускает неполные и некорректные пары; пустой набор → null (явный признак отсутствия данных).
 */
export function averageDurationMinutes(pairs: readonly DurationPair[]): number | null {
  let sum = 0;
  let count = 0;
  for (const pair of pairs) {
    if (pair.start === null || pair.end === null) continue;
    const minutes = (pair.end.getTime() - pair.start.getTime()) / 60_000;
    if (!Number.isFinite(minutes) || minutes < 0) continue;
    sum += minutes;
    count += 1;
  }
  return count === 0 ? null : sum / count;
}

export interface AmountLike {
  readonly amount: number;
}

export interface RevenueSummary {
  readonly grossMinor: number;
  readonly refundedMinor: number;
  readonly netMinor: number;
}

/**
 * Чистая выручка: сумма оплаченных платежей (PAID, т.е. без полностью возвращённых)
 * минус успешные частичные возвраты по этим платежам.
 */
export function computeNetRevenue(
  paidPayments: readonly AmountLike[],
  succeededRefunds: readonly AmountLike[],
): RevenueSummary {
  const grossMinor = paidPayments.reduce((total, payment) => total + payment.amount, 0);
  const refundedMinor = succeededRefunds.reduce((total, refund) => total + refund.amount, 0);
  return { grossMinor, refundedMinor, netMinor: grossMinor - refundedMinor };
}

/** Средний чек в копейках; пустой набор → null. */
export function averageAmountMinor(totalMinor: number, count: number): number | null {
  return count === 0 ? null : totalMinor / count;
}

/**
 * Метрики точности прогноза (MAE/RMSE/Bias) поверх доменной функции модели.
 * Пустой набор → null вместо доменной ошибки: для аналитики отсутствие данных — штатный случай.
 */
export function summarizeForecast(records: readonly ForecastRecord[]): ForecastAccuracyReport | null {
  if (records.length === 0) return null;
  return computeForecastAccuracy(records);
}

export interface PredictionLike {
  readonly predictedDeliveryAt: Date;
  readonly features: unknown;
}

/**
 * Прогноз полного времени выполнения заказа в минутах:
 * сначала features.totalMinutes, иначе разница predictedDeliveryAt − placedAt.
 * Некорректные значения → null.
 */
export function extractPredictedTotalMinutes(prediction: PredictionLike, placedAt: Date): number | null {
  if (prediction.features && typeof prediction.features === 'object' && 'totalMinutes' in prediction.features) {
    const value = Number((prediction.features as Record<string, unknown>).totalMinutes);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  const minutes = (prediction.predictedDeliveryAt.getTime() - placedAt.getTime()) / 60_000;
  return Number.isFinite(minutes) && minutes >= 0 ? minutes : null;
}
