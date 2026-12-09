import { SchedulingError } from '../errors.js';

/**
 * Тип производственной станции.
 * Подготовка и выпечка выполняются на разных ресурсах и потому
 * конвейерно параллельны между позициями; контроль качества и
 * упаковка — завершающие фазы.
 */
export type StationKind = 'PREP' | 'OVEN' | 'QUALITY' | 'PACK';

export interface WorkstationResource {
  readonly id: string;
  readonly kind: StationKind;
  /** Максимум одновременно выполняемых задач (≥ 1). */
  readonly capacity: number;
  /** Недоступные ресурсы исключаются из планирования. */
  readonly available: boolean;
}

/** Уже активная (запланированная ранее) задача на ресурсе, минуты от эпохи планирования. */
export interface ActiveTask {
  readonly resourceId: string;
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface SchedulingRequestItem {
  readonly itemId: string;
  readonly prepMinutes: number;
  readonly bakeMinutes: number;
  readonly qualityMinutes: number;
  readonly packMinutes: number;
}

export interface ScheduledPhase {
  readonly kind: StationKind;
  /** null для мгновенной фазы нулевой длительности. */
  readonly resourceId: string | null;
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface ScheduledItem {
  readonly itemId: string;
  readonly phases: readonly ScheduledPhase[];
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface ScheduleResult {
  readonly items: readonly ScheduledItem[];
  /** Длительность всего расписания от startMinute до конца последней фазы. */
  readonly makespanMinutes: number;
  readonly queueLength: number;
}

interface MutableTask {
  resourceId: string;
  startMinute: number;
  endMinute: number;
}

/**
 * Детерминированный планировщик «как можно раньше» с учётом ёмкости ресурсов.
 * Одинаковые входные данные всегда дают одинаковое расписание:
 * кандидаты старта — startMinute и моменты освобождения ресурсов,
 * при равенстве времён ресурсы перебираются в лексикографическом порядке id.
 */
export class OvenScheduler {
  schedule(
    items: readonly SchedulingRequestItem[],
    resources: readonly WorkstationResource[],
    activeTasks: readonly ActiveTask[],
    startMinute = 0,
  ): ScheduleResult {
    if (!Number.isSafeInteger(startMinute) || startMinute < 0) {
      throw new SchedulingError(
        'INVALID_TIME_COMPONENT',
        'Начальная минута планирования должна быть неотрицательным целым числом',
      );
    }

    const byKind = new Map<StationKind, WorkstationResource[]>();
    for (const resource of resources) {
      if (!Number.isSafeInteger(resource.capacity) || resource.capacity < 1) {
        throw new SchedulingError(
          'INVALID_RESOURCE',
          `Ёмкость ресурса «${resource.id}» должна быть целым числом не меньше 1`,
        );
      }
      if (!resource.available) {
        continue;
      }
      const list = byKind.get(resource.kind) ?? [];
      list.push(resource);
      byKind.set(resource.kind, list);
    }
    for (const list of byKind.values()) {
      list.sort((a, b) => a.id.localeCompare(b.id));
    }

    const tasks: MutableTask[] = activeTasks.map((task) => ({ ...task }));
    const scheduled: ScheduledItem[] = [];

    for (const item of items) {
      this.validateItem(item);
      const phases: ScheduledPhase[] = [];
      let cursor = startMinute;
      const requirements: ReadonlyArray<readonly [StationKind, number]> = [
        ['PREP', item.prepMinutes],
        ['OVEN', item.bakeMinutes],
        ['QUALITY', item.qualityMinutes],
        ['PACK', item.packMinutes],
      ];
      for (const [kind, duration] of requirements) {
        if (duration === 0) {
          phases.push({ kind, resourceId: null, startMinute: cursor, endMinute: cursor });
          continue;
        }
        const pool = byKind.get(kind) ?? [];
        if (pool.length === 0) {
          throw new SchedulingError(
            'NO_AVAILABLE_RESOURCE',
            `Нет доступных ресурсов для фазы «${kind}» (позиция «${item.itemId}»)`,
          );
        }
        let best: { resource: WorkstationResource; start: number } | null = null;
        for (const resource of pool) {
          const start = earliestSlot(resource, tasks, cursor, duration);
          if (best === null || start < best.start) {
            best = { resource, start };
          }
        }
        // best всегда не null: earliestSlot конечен при конечном числе задач.
        const chosen = best as { resource: WorkstationResource; start: number };
        const phase: ScheduledPhase = {
          kind,
          resourceId: chosen.resource.id,
          startMinute: chosen.start,
          endMinute: chosen.start + duration,
        };
        tasks.push({
          resourceId: chosen.resource.id,
          startMinute: phase.startMinute,
          endMinute: phase.endMinute,
        });
        phases.push(phase);
        cursor = phase.endMinute;
      }
      const firstPhase = phases[0];
      const lastPhase = phases[phases.length - 1];
      scheduled.push({
        itemId: item.itemId,
        phases,
        startMinute: firstPhase ? firstPhase.startMinute : startMinute,
        endMinute: lastPhase ? lastPhase.endMinute : startMinute,
      });
    }

    let maxEnd = startMinute;
    for (const item of scheduled) {
      if (item.endMinute > maxEnd) {
        maxEnd = item.endMinute;
      }
    }

    return {
      items: scheduled,
      makespanMinutes: maxEnd - startMinute,
      queueLength: items.length,
    };
  }

  private validateItem(item: SchedulingRequestItem): void {
    const durations: ReadonlyArray<readonly [string, number]> = [
      ['prepMinutes', item.prepMinutes],
      ['bakeMinutes', item.bakeMinutes],
      ['qualityMinutes', item.qualityMinutes],
      ['packMinutes', item.packMinutes],
    ];
    for (const [field, value] of durations) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new SchedulingError(
          'INVALID_DURATION',
          `Длительность ${field} позиции «${item.itemId}» должна быть неотрицательным целым числом минут`,
        );
      }
    }
  }
}

/**
 * Ранняя возможная минута старта задачи длительностью duration на ресурсе
 * с учётом уже занятых интервалов. Пересечение полуинтервалов [s, e):
 * задачи, касающиеся границами, не конфликтуют.
 */
export function earliestSlot(
  resource: WorkstationResource,
  tasks: readonly ActiveTask[],
  fromMinute: number,
  durationMinutes: number,
): number {
  const relevant = tasks
    .filter((task) => task.resourceId === resource.id && task.endMinute > fromMinute)
    .map((task) => ({ start: task.startMinute, end: task.endMinute }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const candidates = new Set<number>([fromMinute]);
  for (const task of relevant) {
    candidates.add(Math.max(fromMinute, task.end));
  }
  const ordered = [...candidates].sort((a, b) => a - b);

  for (const start of ordered) {
    const end = start + durationMinutes;
    if (fitsAt(relevant, start, end, resource.capacity)) {
      return start;
    }
  }
  // Конец последней задачи всегда свободен.
  const lastEnd = relevant.length > 0 ? Math.max(...relevant.map((t) => t.end)) : fromMinute;
  return Math.max(fromMinute, lastEnd);
}

function fitsAt(
  relevant: ReadonlyArray<{ start: number; end: number }>,
  start: number,
  end: number,
  capacity: number,
): boolean {
  const checkpoints = new Set<number>([start]);
  for (const task of relevant) {
    if (task.start > start && task.start < end) {
      checkpoints.add(task.start);
    }
  }
  for (const point of checkpoints) {
    let concurrent = 0;
    for (const task of relevant) {
      if (task.start <= point && task.end > point) {
        concurrent += 1;
      }
    }
    // В точке start новая задача уже занимает место: существующих должно быть < capacity.
    if (concurrent >= capacity) {
      return false;
    }
  }
  return true;
}
