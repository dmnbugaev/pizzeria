/**
 * Порт журнала выполнения бизнес-процесса. Соответствует модели Prisma
 * `ProcessExecutionEvent`: append-only журнал шагов по elementId BPMN.
 */
export interface ProcessStepRecord {
  readonly executionId: string;
  /** Идентификатор элемента BPMN (задача/событие/шлюз), например "Activity_CookPizza". */
  readonly elementId: string;
  readonly sequenceNo: number;
  readonly orderId?: string;
  readonly actorId?: string;
  /** Код определения процесса (BusinessProcessDefinition.code), например "order-fulfillment". */
  readonly definitionCode?: string;
  /** Тип доменного/транспортного события, породившего шаг. */
  readonly eventType?: string;
  /** Исход шлюза BPMN, если шаг — шлюз (PASSED/FAILED/...). */
  readonly gatewayOutcome?: string;
  readonly fromState?: string;
  readonly toState?: string;
  readonly payload?: Record<string, unknown>;
  readonly occurredAt: Date;
}

export interface ProcessExecutionPort {
  /** Следующий порядковый номер шага в рамках executionId (в БД — по COUNT/sequence). */
  nextSequenceNo(executionId: string): Promise<number>;
  /** Добавить шаг в журнал (только append, без перезаписи). */
  appendStep(record: ProcessStepRecord): Promise<void>;
  /** Журнал шагов в порядке записи. */
  listSteps(executionId: string): Promise<ProcessStepRecord[]>;
}

/**
 * Регистратор выполнения бизнес-процесса.
 *
 * Сохраняет КАЖДОЕ посещение элемента как отдельную запись с монотонным
 * sequenceNo: повторные визиты (циклы процесса, возвраты на доработку)
 * сохраняются в последовательности. Путь выполнения восстанавливается
 * из журнала, а НЕ выводится из текущего состояния процесса.
 */
export class ProcessExecutionRecorder {
  constructor(
    private readonly port: ProcessExecutionPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async recordVisit(input: {
    executionId: string;
    elementId: string;
    orderId?: string;
    actorId?: string;
    definitionCode?: string;
    eventType?: string;
    gatewayOutcome?: string;
    fromState?: string;
    toState?: string;
    payload?: Record<string, unknown>;
  }): Promise<ProcessStepRecord> {
    if (!input.executionId.trim() || !input.elementId.trim()) {
      throw new ProcessRecordingError(
        'executionId и elementId обязательны для записи шага процесса',
      );
    }
    const sequenceNo = await this.port.nextSequenceNo(input.executionId);
    const record: ProcessStepRecord = {
      executionId: input.executionId,
      elementId: input.elementId,
      sequenceNo,
      ...(input.orderId !== undefined ? { orderId: input.orderId } : {}),
      ...(input.actorId !== undefined ? { actorId: input.actorId } : {}),
      ...(input.definitionCode !== undefined ? { definitionCode: input.definitionCode } : {}),
      ...(input.eventType !== undefined ? { eventType: input.eventType } : {}),
      ...(input.gatewayOutcome !== undefined ? { gatewayOutcome: input.gatewayOutcome } : {}),
      ...(input.fromState !== undefined ? { fromState: input.fromState } : {}),
      ...(input.toState !== undefined ? { toState: input.toState } : {}),
      ...(input.payload !== undefined ? { payload: input.payload } : {}),
      occurredAt: this.now(),
    };
    await this.port.appendStep(record);
    return record;
  }

  /**
   * Полный путь выполнения: последовательность elementId в порядке
   * посещений, включая повторные. Источник истины — журнал порта.
   */
  async getPath(executionId: string): Promise<readonly string[]> {
    const steps = await this.port.listSteps(executionId);
    return [...steps]
      .sort((a, b) => a.sequenceNo - b.sequenceNo)
      .map((step) => step.elementId);
  }
}

export class ProcessRecordingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProcessRecordingError';
  }
}
