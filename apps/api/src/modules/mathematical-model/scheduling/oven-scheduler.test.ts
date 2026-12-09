import { describe, expect, it } from 'vitest';
import { MathematicalModelError, SchedulingError } from '../errors.js';
import {
  OvenScheduler,
  earliestSlot,
  type SchedulingRequestItem,
  type WorkstationResource,
} from './oven-scheduler.js';

const resources: WorkstationResource[] = [
  { id: 'prep-1', kind: 'PREP', capacity: 1, available: true },
  { id: 'oven-1', kind: 'OVEN', capacity: 2, available: true },
  { id: 'quality-1', kind: 'QUALITY', capacity: 1, available: true },
  { id: 'pack-1', kind: 'PACK', capacity: 1, available: true },
];

const item = (id: string): SchedulingRequestItem => ({
  itemId: id,
  prepMinutes: 5,
  bakeMinutes: 10,
  qualityMinutes: 2,
  packMinutes: 3,
});

describe('OvenScheduler', () => {
  const scheduler = new OvenScheduler();

  it('одна позиция: фазы идут последовательно PREP → OVEN → QUALITY → PACK', () => {
    const result = scheduler.schedule([item('a')], resources, [], 0);
    const scheduled = result.items[0]!;
    expect(scheduled.phases.map((p) => p.kind)).toEqual(['PREP', 'OVEN', 'QUALITY', 'PACK']);
    expect(scheduled.phases[0]).toMatchObject({ resourceId: 'prep-1', startMinute: 0, endMinute: 5 });
    expect(scheduled.phases[1]).toMatchObject({ resourceId: 'oven-1', startMinute: 5, endMinute: 15 });
    expect(scheduled.phases[2]).toMatchObject({ startMinute: 15, endMinute: 17 });
    expect(scheduled.phases[3]).toMatchObject({ startMinute: 17, endMinute: 20 });
    expect(result.makespanMinutes).toBe(20);
  });

  it('конвейер: подготовка следующей позиции идёт параллельно выпечке предыдущей', () => {
    const result = scheduler.schedule([item('a'), item('b')], resources, [], 0);
    const [a, b] = result.items as [typeof result.items[number], typeof result.items[number]];
    const aBake = a.phases.find((p) => p.kind === 'OVEN')!;
    const bPrep = b.phases.find((p) => p.kind === 'PREP')!;
    // b готовится с 5-й минуты, пока a печётся с 5 по 15.
    expect(bPrep.startMinute).toBe(5);
    expect(bPrep.endMinute).toBe(10);
    expect(bPrep.startMinute).toBeLessThan(aBake.endMinute);
  });

  it('ёмкость печи 2: две позиции пекутся одновременно, третья ждёт', () => {
    const result = scheduler.schedule([item('a'), item('b'), item('c')], resources, [], 0);
    const bakeStarts = result.items.map((i) => i.phases.find((p) => p.kind === 'OVEN')!.startMinute);
    // a печётся 5-15, b печётся 10-20 (ёмкость 2), c ждёт до 15.
    expect(bakeStarts).toEqual([5, 10, 15]);
  });

  it('одиночная ёмкость печи: выпечка строго последовательна', () => {
    const singleOven = resources.map((r) =>
      r.kind === 'OVEN' ? { ...r, capacity: 1 } : r,
    );
    const result = scheduler.schedule([item('a'), item('b')], singleOven, [], 0);
    const bakeStarts = result.items.map((i) => i.phases.find((p) => p.kind === 'OVEN')!.startMinute);
    expect(bakeStarts).toEqual([5, 15]);
  });

  it('учитывает уже активные задачи на ресурсе', () => {
    const active = [{ resourceId: 'prep-1', startMinute: 0, endMinute: 30 }];
    const result = scheduler.schedule([item('a')], resources, active, 0);
    expect(result.items[0]!.phases[0]!.startMinute).toBe(30);
  });

  it('недоступный ресурс игнорируется, доступный берёт нагрузку', () => {
    const withBackup: WorkstationResource[] = [
      ...resources,
      { id: 'oven-2', kind: 'OVEN', capacity: 1, available: true },
      { id: 'oven-broken', kind: 'OVEN', capacity: 4, available: false },
    ];
    const result = scheduler.schedule([item('a')], withBackup, [], 0);
    const bake = result.items[0]!.phases.find((p) => p.kind === 'OVEN')!;
    expect(['oven-1', 'oven-2']).toContain(bake.resourceId);
    expect(bake.resourceId).not.toBe('oven-broken');
  });

  it('все ресурсы фазы недоступны → NO_AVAILABLE_RESOURCE', () => {
    const noOvens = resources.map((r) => (r.kind === 'OVEN' ? { ...r, available: false } : r));
    try {
      scheduler.schedule([item('a')], noOvens, [], 0);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SchedulingError);
      expect((error as MathematicalModelError).code).toBe('NO_AVAILABLE_RESOURCE');
      expect((error as Error).message).toContain('OVEN');
    }
  });

  it('некорректная ёмкость → INVALID_RESOURCE', () => {
    try {
      scheduler.schedule([item('a')], [{ ...resources[0]!, capacity: 0 }], [], 0);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_RESOURCE');
    }
  });

  it.each([-1, 1.5, Number.NaN])('некорректная длительность %s → INVALID_DURATION', (bakeMinutes) => {
    try {
      scheduler.schedule([{ ...item('a'), bakeMinutes }], resources, [], 0);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_DURATION');
    }
  });

  it('нулевые фазы мгновенны и не занимают ресурс', () => {
    const zeroed: SchedulingRequestItem = {
      itemId: 'z',
      prepMinutes: 0,
      bakeMinutes: 10,
      qualityMinutes: 0,
      packMinutes: 0,
    };
    const result = scheduler.schedule([zeroed], resources, [], 0);
    const phases = result.items[0]!.phases;
    expect(phases[0]).toMatchObject({ resourceId: null, startMinute: 0, endMinute: 0 });
    expect(phases[1]).toMatchObject({ startMinute: 0, endMinute: 10 });
    expect(result.makespanMinutes).toBe(10);
  });

  it('большая очередь: расписание корректно и детерминировано', () => {
    const items = Array.from({ length: 100 }, (_, i) => item(`order-${i}`));
    const first = scheduler.schedule(items, resources, [], 0);
    const second = scheduler.schedule(items, resources, [], 0);
    expect(first.queueLength).toBe(100);
    expect(JSON.parse(JSON.stringify(first))).toEqual(JSON.parse(JSON.stringify(second)));
    // Фазы внутри каждой позиции не пересекаются и упорядочены.
    for (const scheduled of first.items) {
      for (let i = 1; i < scheduled.phases.length; i += 1) {
        expect(scheduled.phases[i]!.startMinute).toBeGreaterThanOrEqual(
          scheduled.phases[i - 1]!.endMinute,
        );
      }
    }
  });

  it('пустая очередь: makespan 0', () => {
    const result = scheduler.schedule([], resources, [], 5);
    expect(result.items).toHaveLength(0);
    expect(result.makespanMinutes).toBe(0);
  });

  it('отрицательная стартовая минута → INVALID_TIME_COMPONENT', () => {
    try {
      scheduler.schedule([item('a')], resources, [], -1);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_TIME_COMPONENT');
    }
  });

  it('детерминизм при равных слотах: лексикографический порядок id ресурсов', () => {
    const twoOvens: WorkstationResource[] = [
      { id: 'oven-b', kind: 'OVEN', capacity: 1, available: true },
      { id: 'oven-a', kind: 'OVEN', capacity: 1, available: true },
      { id: 'prep-1', kind: 'PREP', capacity: 1, available: true },
      { id: 'quality-1', kind: 'QUALITY', capacity: 1, available: true },
      { id: 'pack-1', kind: 'PACK', capacity: 1, available: true },
    ];
    const result = scheduler.schedule([item('a')], twoOvens, [], 0);
    expect(result.items[0]!.phases.find((p) => p.kind === 'OVEN')!.resourceId).toBe('oven-a');
  });
});

describe('earliestSlot', () => {
  const oven: WorkstationResource = { id: 'oven-1', kind: 'OVEN', capacity: 1, available: true };

  it('пустой ресурс: старт с fromMinute', () => {
    expect(earliestSlot(oven, [], 7, 10)).toBe(7);
  });

  it('занятый интервал: старт после его конца', () => {
    expect(earliestSlot(oven, [{ resourceId: 'oven-1', startMinute: 0, endMinute: 12 }], 0, 10)).toBe(12);
  });

  it('касание границами не считается конфликтом', () => {
    expect(earliestSlot(oven, [{ resourceId: 'oven-1', startMinute: 10, endMinute: 20 }], 0, 10)).toBe(0);
  });

  it('ёмкость 2: параллельный старт допустим, третий ждёт', () => {
    const double: WorkstationResource = { ...oven, capacity: 2 };
    const tasks = [{ resourceId: 'oven-1', startMinute: 0, endMinute: 10 }];
    expect(earliestSlot(double, tasks, 0, 10)).toBe(0);
    const two = [...tasks, { resourceId: 'oven-1', startMinute: 0, endMinute: 10 }];
    expect(earliestSlot(double, two, 0, 10)).toBe(10);
  });

  it('окно между задачами используется, если помещается', () => {
    const tasks = [
      { resourceId: 'oven-1', startMinute: 0, endMinute: 5 },
      { resourceId: 'oven-1', startMinute: 15, endMinute: 25 },
    ];
    expect(earliestSlot(oven, tasks, 0, 10)).toBe(5);
    expect(earliestSlot(oven, tasks, 0, 11)).toBe(25);
  });
});
