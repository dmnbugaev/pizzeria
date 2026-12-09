import { describe, expect, it } from 'vitest';
import {
  averageAmountMinor,
  averageDurationMinutes,
  computeNetRevenue,
  extractPredictedTotalMinutes,
  summarizeForecast,
} from './analytics.helpers.js';

describe('averageDurationMinutes', () => {
  it('пустой набор → null', () => {
    expect(averageDurationMinutes([])).toBeNull();
  });

  it('среднее по корректным парам в минутах', () => {
    const start = new Date('2026-01-01T10:00:00Z');
    const end = new Date('2026-01-01T10:30:00Z');
    expect(averageDurationMinutes([{ start, end }, { start, end }])).toBe(30);
  });

  it('пропускает пары без начала или конца', () => {
    const start = new Date('2026-01-01T10:00:00Z');
    const end = new Date('2026-01-01T10:10:00Z');
    expect(
      averageDurationMinutes([{ start: null, end }, { start, end: null }, { start, end }]),
    ).toBe(10);
  });

  it('пропускает отрицательные длительности (end раньше start)', () => {
    const start = new Date('2026-01-01T10:00:00Z');
    const before = new Date('2026-01-01T09:00:00Z');
    expect(averageDurationMinutes([{ start, end: before }])).toBeNull();
  });

  it('дробное среднее не округляется', () => {
    const start = new Date('2026-01-01T10:00:00Z');
    const pairs = [10, 20].map((minutes) => ({
      start,
      end: new Date(start.getTime() + minutes * 60_000),
    }));
    expect(averageDurationMinutes(pairs)).toBe(15);
  });
});

describe('computeNetRevenue', () => {
  it('нет платежей → нулевая выручка', () => {
    expect(computeNetRevenue([], [])).toEqual({ grossMinor: 0, refundedMinor: 0, netMinor: 0 });
  });

  it('чистая выручка = оплачено − успешные возвраты', () => {
    const result = computeNetRevenue(
      [{ amount: 100_000 }, { amount: 50_000 }],
      [{ amount: 20_000 }],
    );
    expect(result).toEqual({ grossMinor: 150_000, refundedMinor: 20_000, netMinor: 130_000 });
  });

  it('возвраты не превышают выручку в штатном сценарии, но функция не скрывает отрицательный результат', () => {
    const result = computeNetRevenue([{ amount: 10_000 }], [{ amount: 15_000 }]);
    expect(result.netMinor).toBe(-5_000);
  });
});

describe('averageAmountMinor', () => {
  it('пустой набор → null', () => {
    expect(averageAmountMinor(0, 0)).toBeNull();
  });

  it('средний чек в копейках', () => {
    expect(averageAmountMinor(300_000, 3)).toBe(100_000);
  });
});

describe('summarizeForecast', () => {
  it('пустой набор → null (явный признак отсутствия данных, без доменной ошибки)', () => {
    expect(summarizeForecast([])).toBeNull();
  });

  it('делегирует расчёт доменной функции: MAE/RMSE/Bias', () => {
    const metrics = summarizeForecast([
      { actual: 3, forecast: 1 },
      { actual: 1, forecast: 3 },
      { actual: 6, forecast: 2 },
    ]);
    expect(metrics).not.toBeNull();
    expect(metrics!.count).toBe(3);
    expect(metrics!.mae).toBeCloseTo(8 / 3, 10);
    expect(metrics!.rmse).toBeCloseTo(Math.sqrt((4 + 4 + 16) / 3), 10);
    expect(metrics!.bias).toBeCloseTo(4 / 3, 10);
  });

  it('идеальный прогноз → нулевые метрики', () => {
    const metrics = summarizeForecast([{ actual: 10, forecast: 10 }]);
    expect(metrics).toMatchObject({ mae: 0, rmse: 0, bias: 0 });
  });
});

describe('extractPredictedTotalMinutes', () => {
  const placedAt = new Date('2026-01-01T10:00:00Z');

  it('приоритет features.totalMinutes', () => {
    const prediction = {
      predictedDeliveryAt: new Date('2026-01-01T11:00:00Z'),
      features: { totalMinutes: 45 },
    };
    expect(extractPredictedTotalMinutes(prediction, placedAt)).toBe(45);
  });

  it('fallback: разница predictedDeliveryAt − placedAt', () => {
    const prediction = { predictedDeliveryAt: new Date('2026-01-01T11:00:00Z'), features: null };
    expect(extractPredictedTotalMinutes(prediction, placedAt)).toBe(60);
  });

  it('некорректный features.totalMinutes → fallback на даты', () => {
    const prediction = {
      predictedDeliveryAt: new Date('2026-01-01T10:30:00Z'),
      features: { totalMinutes: 'не число' },
    };
    expect(extractPredictedTotalMinutes(prediction, placedAt)).toBe(30);
  });

  it('прогноз раньше размещения заказа → null', () => {
    const prediction = { predictedDeliveryAt: new Date('2026-01-01T09:00:00Z'), features: null };
    expect(extractPredictedTotalMinutes(prediction, placedAt)).toBeNull();
  });

  it('отрицательный features.totalMinutes → fallback на даты', () => {
    const prediction = {
      predictedDeliveryAt: new Date('2026-01-01T10:15:00Z'),
      features: { totalMinutes: -5 },
    };
    expect(extractPredictedTotalMinutes(prediction, placedAt)).toBe(15);
  });
});
