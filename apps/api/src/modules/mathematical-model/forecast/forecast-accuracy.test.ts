import { describe, expect, it } from 'vitest';
import { ForecastAccuracyError, MathematicalModelError } from '../errors.js';
import { computeForecastAccuracy } from './forecast-accuracy.js';

describe('computeForecastAccuracy', () => {
  it('идеальный прогноз: все метрики 0', () => {
    const report = computeForecastAccuracy([
      { actual: 10, forecast: 10 },
      { actual: 20, forecast: 20 },
    ]);
    expect(report.count).toBe(2);
    expect(report.errors).toEqual([0, 0]);
    expect(report.mae).toBe(0);
    expect(report.rmse).toBe(0);
    expect(report.bias).toBe(0);
  });

  it('error = actual - forecast, absoluteErrors = |error|', () => {
    const report = computeForecastAccuracy([
      { actual: 10, forecast: 12 },
      { actual: 5, forecast: 1 },
    ]);
    expect(report.errors).toEqual([-2, 4]);
    expect(report.absoluteErrors).toEqual([2, 4]);
  });

  it('MAE, RMSE, Bias на эталонном наборе', () => {
    const report = computeForecastAccuracy([
      { actual: 3, forecast: 1 }, // e = 2
      { actual: 1, forecast: 3 }, // e = -2
      { actual: 6, forecast: 2 }, // e = 4
    ]);
    expect(report.mae).toBeCloseTo(8 / 3, 10);
    expect(report.rmse).toBeCloseTo(Math.sqrt((4 + 4 + 16) / 3), 10);
    expect(report.bias).toBeCloseTo(4 / 3, 10);
  });

  it('Bias > 0: систематическое занижение прогноза; Bias < 0: завышение', () => {
    const underestimated = computeForecastAccuracy([{ actual: 10, forecast: 5 }]);
    expect(underestimated.bias).toBe(5);
    const overestimated = computeForecastAccuracy([{ actual: 5, forecast: 10 }]);
    expect(overestimated.bias).toBe(-5);
  });

  it('RMSE штрафует крупные ошибки сильнее MAE', () => {
    const report = computeForecastAccuracy([
      { actual: 100, forecast: 0 },
      { actual: 0, forecast: 0 },
    ]);
    expect(report.rmse).toBeGreaterThan(report.mae);
  });

  it('одна запись: MAE = |e|, RMSE = |e|, Bias = e', () => {
    const report = computeForecastAccuracy([{ actual: 7, forecast: 4 }]);
    expect(report.count).toBe(1);
    expect(report.mae).toBe(3);
    expect(report.rmse).toBe(3);
    expect(report.bias).toBe(3);
  });

  it('пустой набор → FORECAST_EMPTY_DATASET', () => {
    try {
      computeForecastAccuracy([]);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ForecastAccuracyError);
      expect((error as MathematicalModelError).code).toBe('FORECAST_EMPTY_DATASET');
      expect((error as Error).message).toContain('пуст');
    }
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    'неконечные значения %s → FORECAST_INVALID_VALUE',
    (bad) => {
      try {
        computeForecastAccuracy([{ actual: bad, forecast: 1 }]);
        expect.unreachable();
      } catch (error) {
        expect((error as MathematicalModelError).code).toBe('FORECAST_INVALID_VALUE');
      }
      try {
        computeForecastAccuracy([{ actual: 1, forecast: bad }]);
        expect.unreachable();
      } catch (error) {
        expect((error as MathematicalModelError).code).toBe('FORECAST_INVALID_VALUE');
      }
    },
  );

  it('отрицательные значения допустимы (например, отклонения спроса)', () => {
    const report = computeForecastAccuracy([{ actual: -5, forecast: -10 }]);
    expect(report.errors).toEqual([5]);
  });
});
