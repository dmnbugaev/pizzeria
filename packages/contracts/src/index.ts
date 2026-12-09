import { z } from 'zod';

export * from './localization.js';

export const RoleSchema = z.enum(['CUSTOMER', 'ADMIN', 'KITCHEN', 'COURIER']);
export type Role = z.infer<typeof RoleSchema>;

export const OrderStatusSchema = z.enum([
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_FAILED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'COOKING',
  'QUALITY_CHECK',
  'REQUIRES_RESOLUTION',
  'PACKAGING',
  'READY',
  'DELIVERING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PaymentStatusSchema = z.enum([
  'PENDING',
  'DEFERRED',
  'PROCESSING',
  'PAID',
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
  'REFUND_FAILED',
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const FulfillmentMethodSchema = z.enum(['PICKUP', 'DELIVERY']);
export type FulfillmentMethod = z.infer<typeof FulfillmentMethodSchema>;

export const PaymentMethodSchema = z.enum(['ONLINE', 'ON_RECEIPT']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const ProductKindSchema = z.enum(['PIZZA', 'DRINK', 'SNACK', 'DESSERT', 'COMBO', 'SAUCE']);
export type ProductKind = z.infer<typeof ProductKindSchema>;

export const MoneySchema = z.object({
  amountMinor: z.number().int().nonnegative().safe(),
  currency: z.literal('RUB'),
});
export type Money = z.infer<typeof MoneySchema>;

export const PizzaConfigurationSchema = z.object({
  sizeId: z.string().min(1),
  doughId: z.string().min(1),
  extraIngredientIds: z.array(z.string().min(1)).max(30).default([]),
  removedIngredientIds: z.array(z.string().min(1)).max(30).default([]),
  sauceIds: z.array(z.string().min(1)).max(10).default([]),
}).strict();

export type PizzaConfiguration = z.infer<typeof PizzaConfigurationSchema>;

export const CartItemInputSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(20),
  configuration: PizzaConfigurationSchema.optional(),
}).strict();
export type CartItemInput = z.infer<typeof CartItemInputSchema>;

export const ContactDataSchema = z.object({
  customerName: z.string().trim().min(2).max(80),
  phone: z.string().regex(/^\+7\d{10}$/, 'INVALID_PHONE'),
  email: z.string().email().max(254).optional(),
  comment: z.string().trim().max(1000).optional(),
}).strict();
export type ContactData = z.infer<typeof ContactDataSchema>;

export const DeliveryAddressInputSchema = z.object({
  address: z.string().trim().min(5).max(250),
  apartment: z.string().trim().max(30).optional(),
  entrance: z.string().trim().max(20).optional(),
  floor: z.string().trim().max(20).optional(),
  comment: z.string().trim().max(500).optional(),
}).strict();
export type DeliveryAddressInput = z.infer<typeof DeliveryAddressInputSchema>;

export const QuoteRequestSchema = z.object({
  cartId: z.string().min(1),
  fulfillmentMethod: FulfillmentMethodSchema,
  contact: ContactDataSchema,
  deliveryAddress: DeliveryAddressInputSchema.optional(),
  promotionCode: z.string().trim().max(40).optional(),
}).strict();
export type QuoteRequest = z.infer<typeof QuoteRequestSchema>;

export const CheckoutConfirmSchema = z.object({
  quoteId: z.string().min(1),
  paymentMethod: PaymentMethodSchema,
  idempotencyKey: z.string().uuid(),
}).strict();
export type CheckoutConfirm = z.infer<typeof CheckoutConfirmSchema>;

export const AuthCredentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
}).strict();
export type AuthCredentials = z.infer<typeof AuthCredentialsSchema>;

export const RegisterSchema = AuthCredentialsSchema.extend({
  name: z.string().trim().min(2).max(80),
  phone: z.string().regex(/^\+7\d{10}$/, 'INVALID_PHONE'),
}).strict();
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  requestId: string;
  details?: Record<string, string[]>;
}

export interface CalculationBreakdown {
  subtotal: Money;
  discount: Money;
  deliveryCost: Money;
  total: Money;
  strategy: string;
  modelVersion: string;
  inputs: Record<string, unknown>;
  intermediateValues: Record<string, number>;
  assumptions: string[];
}

export interface CheckoutQuote {
  id: string;
  cartId: string;
  cartVersion: number;
  fulfillmentMethod: FulfillmentMethod;
  calculation: CalculationBreakdown;
  predictedPreparationMinutes: number;
  predictedDeliveryMinutes: number | null;
  predictedCompletionAt: string;
  estimationStrategy: string;
  createdAt: string;
  expiresAt: string;
}

export interface OrderEventEnvelope {
  eventId: string;
  eventType: string;
  orderId: string;
  orderVersion: number;
  occurredAt: string;
  payload: Record<string, unknown>;
}
