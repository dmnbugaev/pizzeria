import {
  DemoProviderError,
  type DemoInvoice,
  type DemoInvoiceStatus,
  type DemoIssueInvoiceCommand,
  type DemoIssueInvoiceOptions,
  type DemoPaymentProviderScenarios,
  type DemoProviderErrorCode,
  type DemoReversal,
} from './demo-payment-provider.types.js';

/** Разбор суммы "1990.00" (major units, строка) в копейки. */
function parseMajorAmount(amount: string): number {
  const match = /^(\d+)\.(\d{2})$/.exec(amount);
  if (!match || match[1] === undefined || match[2] === undefined) {
    throw new DemoProviderError(
      'MALFORMED_REQUEST',
      `Malformed amount "${amount}": expected "<major>.<2 digits>"`,
    );
  }
  const value = Number(match[1]) * 100 + Number(match[2]);
  if (!Number.isSafeInteger(value)) {
    throw new DemoProviderError('MALFORMED_REQUEST', `Amount "${amount}" is out of range`);
  }
  return value;
}

/** Форматирование копеек в строку major units. */
function formatMajorAmount(minor: number): string {
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}

const AMOUNT_SUFFIX_FAILURES: Readonly<Record<string, DemoProviderErrorCode>> = {
  '01': 'INSUFFICIENT_FUNDS',
  '02': 'FRAUD_SUSPECTED',
  '03': 'ACQUIRER_DOWN',
  '04': 'CARD_DECLINED',
};

const DECLINE_MESSAGES: Readonly<Record<string, string>> = {
  INSUFFICIENT_FUNDS: 'Insufficient funds on the card',
  FRAUD_SUSPECTED: 'Transaction rejected by the antifraud system',
  ACQUIRER_DOWN: 'Acquiring host is temporarily unavailable',
  CARD_DECLINED: 'Card declined by the issuer',
};

interface InvoiceRecord {
  invoiceReference: string;
  clientRef: string;
  status: DemoInvoiceStatus;
  amountMinor: number;
  currency: string;
  capturedMinor: number;
  reversedMinor: number;
  lastTransactionId?: string;
  declineCode?: DemoProviderErrorCode;
  declineMessage?: string;
}

/** Отпечаток команды, зафиксированный под ключом идемпотентности. */
interface IssuedInvoiceFingerprint {
  clientRef: string;
  amountMinor: number;
  currency: string;
}

/** Отпечаток возврата, зафиксированный под ключом идемпотентности. */
interface ReversalRecord {
  invoiceReference: string;
  amountMinor: number;
  reversal: DemoReversal;
}

/**
 * Независимый демо-провайдер «DemoPay». Ничего не знает о домене Anime Pizza.
 *
 * Поведение полностью детерминировано (без random):
 *  - отказы по явным сценариям `declineByClientRef`, по per-call опции
 *    `forceDeclineCode` (только при создании нового инвойса, не при replay),
 *    либо по суффиксу суммы в копейках: xx.01 → недостаточно средств,
 *    xx.02 → антифрод, xx.03 → эквайер недоступен (retryable), xx.04 → отказ банка;
 *  - идемпотентность по idempotencyKey: повторный issueInvoice возвращает
 *    ранее выставленный инвойс без повторного списания; replay с другим
 *    содержимым команды (clientRef/amount/currency) отклоняется
 *    IDEMPOTENCY_MISMATCH;
 *  - reverseInvoice идемпотентен по idempotencyKey: replay возвращает тот же
 *    reversal; конфликт содержимого → IDEMPOTENCY_MISMATCH;
 *  - сценарий «отложенного списания»: holdInvoicesForClient(clientRef)
 *    оставляет НОВЫЕ инвойсы клиента в ISSUED (деньги не списаны), пока
 *    settleIssuedInvoice(invoiceReference) не выполнит захват — так
 *    детерминированно воспроизводится промежуточный PENDING у адаптера.
 */
export class DemoPaymentProvider {
  private readonly invoices = new Map<string, InvoiceRecord>();
  private readonly invoiceByIdempotencyKey = new Map<string, string>();
  private readonly invoiceFingerprintByKey = new Map<string, IssuedInvoiceFingerprint>();
  private invoiceSequence = 0;
  private transactionSequence = 0;
  private readonly reversalByKey = new Map<string, ReversalRecord>();
  private reversalSequence = 0;
  private readonly heldClientRefs = new Set<string>();

  constructor(private readonly scenarios: DemoPaymentProviderScenarios = {}) {}

  /**
   * Демо-сценарий «отложенное списание»: новые инвойсы с этим clientRef
   * остаются в ISSUED до явного settleIssuedInvoice. На идемпотентный replay
   * ранее выставленного инвойса удержание не влияет. Отказы (явные и по
   * суффиксу суммы) имеют приоритет над удержанием.
   */
  holdInvoicesForClient(clientRef: string): void {
    this.heldClientRefs.add(clientRef);
  }

  /** Снимает удержание отложенного списания для новых инвойсов клиента. */
  releaseInvoiceHold(clientRef: string): void {
    this.heldClientRefs.delete(clientRef);
  }

  /**
   * Завершает отложенное списание: ISSUED → CAPTURED с присвоением id
   * транзакции. Идемпотентно: повторный settle уже захваченного инвойса
   * возвращает его состояние без новой транзакции.
   */
  settleIssuedInvoice(invoiceReference: string): DemoInvoice {
    const record = this.invoices.get(invoiceReference);
    if (!record) {
      throw new DemoProviderError(
        'INVOICE_NOT_FOUND',
        `Invoice "${invoiceReference}" was not found`,
      );
    }
    if (record.status === 'CAPTURED') {
      return this.toInvoice(record);
    }
    if (record.status !== 'ISSUED') {
      throw new DemoProviderError(
        'INVALID_INVOICE_STATE',
        `Invoice "${invoiceReference}" in state ${record.status} cannot be settled`,
      );
    }
    this.transactionSequence += 1;
    record.status = 'CAPTURED';
    record.capturedMinor = record.amountMinor;
    record.lastTransactionId = `txn_${String(this.transactionSequence).padStart(8, '0')}`;
    return this.toInvoice(record);
  }

  issueInvoice(command: DemoIssueInvoiceCommand, options: DemoIssueInvoiceOptions = {}): DemoInvoice {
    const amountMinor = parseMajorAmount(command.amount);
    if (amountMinor <= 0) {
      throw new DemoProviderError('MALFORMED_REQUEST', 'Amount must be positive');
    }
    if (command.currency !== 'RUB') {
      throw new DemoProviderError('MALFORMED_REQUEST', `Unsupported currency "${command.currency}"`);
    }
    if (!command.idempotencyKey.trim()) {
      throw new DemoProviderError('MALFORMED_REQUEST', 'idempotencyKey is required');
    }

    const existingRef = this.invoiceByIdempotencyKey.get(command.idempotencyKey);
    if (existingRef !== undefined) {
      const fingerprint = this.invoiceFingerprintByKey.get(command.idempotencyKey);
      if (
        !fingerprint ||
        fingerprint.clientRef !== command.clientRef ||
        fingerprint.amountMinor !== amountMinor ||
        fingerprint.currency !== command.currency
      ) {
        throw new DemoProviderError(
          'IDEMPOTENCY_MISMATCH',
          `Idempotency key was already used with a different invoice payload`,
        );
      }
      const existing = this.invoices.get(existingRef);
      if (existing) {
        // Идемпотентный replay: возвращаем исходный инвойс, forceDeclineCode
        // намеренно игнорируется — повтор не должен менять сохранённый результат.
        return this.toInvoice(existing);
      }
    }

    this.invoiceSequence += 1;
    const record: InvoiceRecord = {
      invoiceReference: `INV-${String(this.invoiceSequence).padStart(6, '0')}`,
      clientRef: command.clientRef,
      status: 'ISSUED',
      amountMinor,
      currency: command.currency,
      capturedMinor: 0,
      reversedMinor: 0,
    };

    const declineCode = options.forceDeclineCode ?? this.resolveDeclineCode(command.clientRef, amountMinor);
    if (declineCode !== null) {
      record.status = 'DECLINED';
      record.declineCode = declineCode;
      record.declineMessage = DECLINE_MESSAGES[declineCode] ?? 'Declined';
    } else if (this.heldClientRefs.has(command.clientRef)) {
      // Отложенное списание: инвойс выставлен, деньги НЕ списаны — захват
      // выполнит settleIssuedInvoice. Записи идемпотентности фиксируются
      // так же, поэтому replay вернёт именно этот инвойс.
    } else {
      // Демо-эквайринг: списание выполняется синхронно при выставлении инвойса.
      this.transactionSequence += 1;
      record.status = 'CAPTURED';
      record.capturedMinor = amountMinor;
      record.lastTransactionId = `txn_${String(this.transactionSequence).padStart(8, '0')}`;
    }

    this.invoices.set(record.invoiceReference, record);
    this.invoiceByIdempotencyKey.set(command.idempotencyKey, record.invoiceReference);
    this.invoiceFingerprintByKey.set(command.idempotencyKey, {
      clientRef: command.clientRef,
      amountMinor,
      currency: command.currency,
    });
    return this.toInvoice(record);
  }

  getInvoiceState(invoiceReference: string): DemoInvoice {
    const record = this.invoices.get(invoiceReference);
    if (!record) {
      throw new DemoProviderError(
        'INVOICE_NOT_FOUND',
        `Invoice "${invoiceReference}" was not found`,
      );
    }
    return this.toInvoice(record);
  }

  reverseInvoice(invoiceReference: string, amount: string, reason: string, idempotencyKey = ''): DemoReversal {
    const refundMinor = parseMajorAmount(amount);
    if (idempotencyKey) {
      const previous = this.reversalByKey.get(idempotencyKey);
      if (previous) {
        if (previous.invoiceReference !== invoiceReference || previous.amountMinor !== refundMinor) {
          throw new DemoProviderError(
            'IDEMPOTENCY_MISMATCH',
            'Idempotency key was already used with a different reversal payload',
          );
        }
        return previous.reversal;
      }
    }
    if (!reason.trim()) {
      throw new DemoProviderError('MALFORMED_REQUEST', 'Reversal reason is required');
    }
    if (refundMinor <= 0) {
      throw new DemoProviderError('MALFORMED_REQUEST', 'Reversal amount must be positive');
    }
    const record = this.invoices.get(invoiceReference);
    if (!record) {
      throw new DemoProviderError(
        'INVOICE_NOT_FOUND',
        `Invoice "${invoiceReference}" was not found`,
      );
    }
    if (record.status !== 'CAPTURED' && record.status !== 'PARTIALLY_REVERSED') {
      throw new DemoProviderError(
        'INVALID_INVOICE_STATE',
        `Invoice "${invoiceReference}" in state ${record.status} cannot be reversed`,
      );
    }
    const refundable = record.capturedMinor - record.reversedMinor;
    if (refundMinor > refundable) {
      throw new DemoProviderError(
        'REFUND_LIMIT_EXCEEDED',
        `Reversal ${formatMajorAmount(refundMinor)} exceeds refundable ${formatMajorAmount(refundable)}`,
      );
    }

    this.reversalSequence += 1;
    record.reversedMinor += refundMinor;
    record.status = record.reversedMinor === record.capturedMinor ? 'REVERSED' : 'PARTIALLY_REVERSED';

    const reversal: DemoReversal = {
      reversalId: `rvsl_${String(this.reversalSequence).padStart(8, '0')}`,
      invoiceReference,
      amount: formatMajorAmount(refundMinor),
      status: 'COMPLETED',
    };
    if (idempotencyKey) {
      this.reversalByKey.set(idempotencyKey, { invoiceReference, amountMinor: refundMinor, reversal });
    }
    return reversal;
  }

  private resolveDeclineCode(clientRef: string, amountMinor: number): DemoProviderErrorCode | null {
    const explicit = this.scenarios.declineByClientRef?.[clientRef];
    if (explicit !== undefined) {
      return explicit;
    }
    const suffix = String(amountMinor % 100).padStart(2, '0');
    return AMOUNT_SUFFIX_FAILURES[suffix] ?? null;
  }

  private toInvoice(record: InvoiceRecord): DemoInvoice {
    return {
      invoiceReference: record.invoiceReference,
      clientRef: record.clientRef,
      status: record.status,
      amount: formatMajorAmount(record.amountMinor),
      currency: record.currency,
      ...(record.lastTransactionId !== undefined
        ? { lastTransactionId: record.lastTransactionId }
        : {}),
      ...(record.declineCode !== undefined ? { declineCode: record.declineCode } : {}),
      ...(record.declineMessage !== undefined ? { declineMessage: record.declineMessage } : {}),
      capturedTotal: formatMajorAmount(record.capturedMinor),
      reversedTotal: formatMajorAmount(record.reversedMinor),
    };
  }
}
