// Публичный API платёжного модуля (для последующего Nest DI).
export {
  PaymentError,
  PaymentDeclinedError,
  PaymentProviderUnavailableError,
  type PaymentErrorCode,
} from './domain/payment.errors.js';
export type {
  CreatePaymentRequest,
  GatewayPayment,
  GatewayPaymentStatus,
  GatewayRefund,
  GatewayRefundStatus,
  PaymentFailureCode,
  PaymentGateway,
  RefundPaymentRequest,
  VerifyPaymentRequest,
} from './domain/payment-gateway.port.js';
export { PaymentCreator, type PaymentInitializationResult } from './factory/payment-creator.js';
export type {
  PaymentContext,
  PaymentHandler,
  PaymentInitializationCommand,
  PaymentInitiationOutcome,
  PaymentInitiationStatus,
  PaymentMethodKind,
} from './factory/payment-handler.js';
export {
  OnlinePaymentCreator,
  OnlinePaymentHandler,
} from './factory/online-payment.creator.js';
export {
  DeferredPaymentCreator,
  DeferredPaymentHandler,
} from './factory/deferred-payment.creator.js';
