import type {
  AuthUser,
  FulfillmentMethod,
  Money,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductKind,
  Role,
} from '@anime-pizza/contracts';

export type {
  AuthUser,
  FulfillmentMethod,
  Money,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductKind,
  Role,
};
export type { ApiErrorBody, CalculationBreakdown, CheckoutQuote, OrderEventEnvelope } from '@anime-pizza/contracts';

export interface Category {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface ProductVariant {
  sizeId: string;
  label: string;
  diameterCm: number | null;
  coefficient: number;
}

export interface DoughOption {
  id: string;
  label: string;
  surchargeMinor: number;
}

export interface IngredientOption {
  id: string;
  name: string;
  priceMinor: number;
  isDefault: boolean;
}

export interface SauceOption {
  id: string;
  name: string;
  priceMinor: number;
}

export interface Product {
  id: string;
  categoryId: string;
  kind: ProductKind;
  slug: string;
  name: string;
  description: string;
  basePrice: Money;
  imageVariant: string;
  isAvailable: boolean;
  isNew: boolean;
  isPopular: boolean;
  spicyLevel: number;
  variants: ProductVariant[];
  doughOptions: DoughOption[];
  ingredients: IngredientOption[];
  sauces: SauceOption[];
}

export interface ProductsPage {
  items: Product[];
  total: number;
  page: number;
  limit: number;
}

export interface CartItem {
  id: string;
  productId: string;
  productName: string;
  imageVariant: string;
  quantity: number;
  configuration: {
    sizeId: string;
    sizeLabel: string;
    doughId: string;
    doughLabel: string;
    extras: { id: string; name: string; priceMinor: number }[];
    removals: { id: string; name: string }[];
    sauces: { id: string; name: string; priceMinor: number }[];
  } | null;
  unitPrice: Money;
  lineTotal: Money;
}

export interface Cart {
  id: string;
  version: number;
  items: CartItem[];
  subtotal: Money;
}

export interface PriceRecalculation {
  unitPrice: Money;
  breakdown: { label: string; amountMinor: number }[];
}

export interface OrderItemView extends CartItem {
  orderId: string;
}

export interface OrderSummary {
  id: string;
  number: string;
  status: OrderStatus;
  version: number;
  fulfillmentMethod: FulfillmentMethod;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  total: Money;
  itemsCount: number;
  createdAt: string;
  predictedCompletionAt: string | null;
}

export interface OrderDetails extends OrderSummary {
  items: CartItem[];
  subtotal: Money;
  discount: Money;
  deliveryCost: Money;
  address: string | null;
  customerName: string;
  phone: string;
  comment: string | null;
  events: OrderEventView[];
}

export interface OrderEventView {
  eventId: string;
  eventType: string;
  status: OrderStatus | null;
  orderVersion: number;
  occurredAt: string;
  message: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface ProcessInfo {
  id: string;
  name: string;
  description: string;
}

export interface KitchenQueueEntry {
  orderId: string;
  number: string;
  status: OrderStatus;
  version: number;
  items: { name: string; quantity: number; note: string | null }[];
  createdAt: string;
  allowedTransitions: OrderStatus[];
}

export interface DeliveryAssignment {
  deliveryId: string;
  orderId: string;
  number: string;
  status: OrderStatus;
  version: number;
  address: string;
  customerName: string;
  phone: string;
  comment: string | null;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  totalMinor: number;
  allowedTransitions: OrderStatus[];
}

export interface MathModelInput {
  items: {
    productId: string;
    quantity: number;
    basePriceMinor: number;
    sizeCoefficient: number;
    doughSurchargeMinor: number;
    addonPricesMinor: number[];
  }[];
  fulfillmentMethod: FulfillmentMethod;
  distanceKm: number;
  promotionPercent: number;
  deliveryBaseMinor: number;
  perKmRateMinor: number;
  freeThresholdMinor: number | null;
}

export interface MathModelChart {
  id: string;
  title: string;
  formula: string;
  xLabel: string;
  yLabel: string;
  x: (string | number)[];
  series: { name: string; values: number[] }[];
}

export interface MathModelResult {
  modelVersion: string;
  strategy: string;
  subtotalMinor: number;
  discountMinor: number;
  deliveryMinor: number;
  totalMinor: number;
  intermediateValues: Record<string, number>;
  assumptions: string[];
  charts: MathModelChart[];
}

export interface AdminDashboard {
  ordersToday: number;
  revenueToday: Money;
  activeOrders: number;
  averageCheck: Money;
  ordersByStatus: { status: OrderStatus; count: number }[];
  revenueByDay: { date: string; totalMinor: number }[];
}
