import { describe, expect, it } from 'vitest';
import {
  ProcessExecutionRecorder,
  ProcessRecordingError,
  type ProcessExecutionPort,
  type ProcessStepRecord,
} from './process-execution-recorder.js';

class InMemoryProcessExecutionPort implements ProcessExecutionPort {
  readonly steps: ProcessStepRecord[] = [];

  nextSequenceNo(executionId: string): Promise<number> {
    return Promise.resolve(
      this.steps.filter((s) => s.executionId === executionId).length + 1,
    );
  }
  appendStep(record: ProcessStepRecord): Promise<void> {
    this.steps.push(record);
    return Promise.resolve();
  }
  listSteps(executionId: string): Promise<ProcessStepRecord[]> {
    return Promise.resolve(this.steps.filter((s) => s.executionId === executionId));
  }
}

describe('ProcessExecutionRecorder', () => {
  it('сохраняет elementId каждого посещения через порт с монотонной последовательностью', async () => {
    const port = new InMemoryProcessExecutionPort();
    const recorder = new ProcessExecutionRecorder(
      port,
      () => new Date('2026-12-08T12:00:00Z'),
    );

    await recorder.recordVisit({ executionId: 'exec-1', elementId: 'StartEvent_Order' });
    await recorder.recordVisit({
      executionId: 'exec-1',
      elementId: 'Activity_ConfirmOrder',
      orderId: 'order-1',
      actorId: 'admin-1',
    });
    await recorder.recordVisit({ executionId: 'exec-1', elementId: 'Activity_CookPizza' });

    expect(port.steps.map((s) => s.sequenceNo)).toEqual([1, 2, 3]);
    expect(port.steps[1]).toMatchObject({
      elementId: 'Activity_ConfirmOrder',
      orderId: 'order-1',
      actorId: 'admin-1',
    });
  });

  it('повторные визиты (циклы процесса) сохраняются как отдельные шаги пути', async () => {
    const port = new InMemoryProcessExecutionPort();
    const recorder = new ProcessExecutionRecorder(port);

    // Процесс с возвратом: проверка качества → доработка → повторная проверка.
    await recorder.recordVisit({ executionId: 'exec-2', elementId: 'Activity_QualityCheck' });
    await recorder.recordVisit({ executionId: 'exec-2', elementId: 'Activity_CookPizza' });
    await recorder.recordVisit({ executionId: 'exec-2', elementId: 'Activity_QualityCheck' });
    await recorder.recordVisit({ executionId: 'exec-2', elementId: 'Activity_Packaging' });

    // Путь восстанавливается из журнала, а не из текущего состояния.
    expect(await recorder.getPath('exec-2')).toEqual([
      'Activity_QualityCheck',
      'Activity_CookPizza',
      'Activity_QualityCheck',
      'Activity_Packaging',
    ]);
  });

  it('пути разных выполнений изолированы', async () => {
    const port = new InMemoryProcessExecutionPort();
    const recorder = new ProcessExecutionRecorder(port);

    await recorder.recordVisit({ executionId: 'exec-A', elementId: 'Step_1' });
    await recorder.recordVisit({ executionId: 'exec-B', elementId: 'Step_9' });

    expect(await recorder.getPath('exec-A')).toEqual(['Step_1']);
    expect(await recorder.getPath('exec-B')).toEqual(['Step_9']);
  });

  it('валидация: пустые executionId/elementId отклоняются', async () => {
    const recorder = new ProcessExecutionRecorder(new InMemoryProcessExecutionPort());

    await expect(
      recorder.recordVisit({ executionId: ' ', elementId: 'Step_1' }),
    ).rejects.toThrow(ProcessRecordingError);
    await expect(
      recorder.recordVisit({ executionId: 'exec-1', elementId: '' }),
    ).rejects.toThrow(ProcessRecordingError);
  });
});
