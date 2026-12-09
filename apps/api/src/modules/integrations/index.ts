// Публичный API интеграционного модуля (для последующего Nest DI).
export { DemoPaymentProvider } from './demo-payments/demo-payment-provider.js';
export {
  DemoProviderError,
  type DemoInvoice,
  type DemoInvoiceStatus,
  type DemoIssueInvoiceCommand,
  type DemoPaymentProviderScenarios,
  type DemoProviderErrorCode,
  type DemoReversal,
} from './demo-payments/demo-payment-provider.types.js';
export {
  DemoPaymentGatewayAdapter,
  minorUnitsToProviderAmount,
} from './demo-payments/demo-payment-gateway.adapter.js';
export {
  canonicalJson,
  fingerprintOf,
  type IdempotencyClaim,
  type IdempotencyRecordStatus,
  type IdempotencyRecordView,
  type IdempotencyStore,
} from './idempotency/idempotency.port.js';
export {
  IdempotencyService,
  type IdempotentExecution,
  type IdempotencyServiceOptions,
} from './idempotency/idempotency.service.js';
export { InMemoryIdempotencyStore } from './idempotency/in-memory-idempotency.store.js';
export { TelegramConfigError, TelegramModule } from './telegram/telegram.module.js';
export type {
  TelegramAttemptPort,
  TelegramAttemptRecord,
  TelegramDemoScenarios,
  TelegramErrorCode,
  TelegramErrorInfo,
  TelegramFetch,
  TelegramModuleConfig,
  TelegramParseMode,
  TelegramSendCommand,
  TelegramSendResult,
} from './telegram/telegram.types.js';
export {
  escapeTelegramHtml,
  TelegramNotificationAdapter,
  type TelegramChatIdResolver,
} from './telegram/telegram-notification.adapter.js';
