-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- Required by users.email (CITEXT). PostgreSQL must permit CREATE EXTENSION.
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'ADMIN', 'KITCHEN', 'COURIER');

-- CreateEnum
CREATE TYPE "ProductKind" AS ENUM ('PIZZA', 'DRINK', 'SNACK', 'DESSERT', 'COMBO', 'SAUCE');

-- CreateEnum
CREATE TYPE "CartStatus" AS ENUM ('ACTIVE', 'CHECKED_OUT', 'ABANDONED');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('VALID', 'EXPIRED', 'CONSUMED');

-- CreateEnum
CREATE TYPE "OptionAction" AS ENUM ('INCLUDED', 'EXTRA', 'REMOVED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('CREATED', 'PENDING_PAYMENT', 'PAYMENT_FAILED', 'PENDING_CONFIRMATION', 'CONFIRMED', 'COOKING', 'QUALITY_CHECK', 'REQUIRES_RESOLUTION', 'PACKAGING', 'READY', 'DELIVERING', 'COMPLETED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProblemType" AS ENUM ('PAYMENT', 'INGREDIENT', 'QUALITY', 'DELIVERY', 'CUSTOMER_REQUEST', 'OTHER');

-- CreateEnum
CREATE TYPE "ProblemStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'DEFERRED', 'PROCESSING', 'PAID', 'FAILED', 'REFUND_PENDING', 'REFUNDED', 'REFUND_FAILED');

-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('BICYCLE', 'SCOOTER', 'CAR', 'ON_FOOT');

-- CreateEnum
CREATE TYPE "KitchenResourceType" AS ENUM ('OVEN', 'PREP_STATION', 'PACKAGING_STATION');

-- CreateEnum
CREATE TYPE "KitchenTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'PAUSED');

-- CreateEnum
CREATE TYPE "QualityCheckStatus" AS ENUM ('PENDING', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'SMS', 'PUSH', 'IN_APP');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'READ');

-- CreateEnum
CREATE TYPE "DeliveryAttemptStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "PromotionKind" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT', 'FREE_DELIVERY');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" CITEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_profiles" (
    "userId" UUID NOT NULL,
    "loyaltyPoints" INTEGER NOT NULL DEFAULT 0,
    "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "kind" "ProductKind" NOT NULL,
    "basePrice" INTEGER NOT NULL,
    "imageUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isCustomizable" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pizza_sizes" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "diameterCm" INTEGER NOT NULL,
    "priceMultiplierBps" INTEGER NOT NULL DEFAULT 10000,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "pizza_sizes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dough_types" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceDelta" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "dough_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingredients" (
    "id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "extraPrice" INTEGER NOT NULL,
    "allergens" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_ingredients" (
    "productId" UUID NOT NULL,
    "ingredientId" UUID NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT true,
    "isRemovable" BOOLEAN NOT NULL DEFAULT true,
    "extraPrice" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_ingredients_pkey" PRIMARY KEY ("productId","ingredientId")
);

-- CreateTable
CREATE TABLE "combos" (
    "productId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "combos_pkey" PRIMARY KEY ("productId")
);

-- CreateTable
CREATE TABLE "combo_items" (
    "comboId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "combo_items_pkey" PRIMARY KEY ("comboId","productId")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PromotionKind" NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_rules" (
    "id" UUID NOT NULL,
    "promotionId" UUID NOT NULL,
    "categoryId" UUID,
    "productId" UUID,
    "minOrderAmount" INTEGER NOT NULL DEFAULT 0,
    "discountPercentBps" INTEGER NOT NULL DEFAULT 0,
    "discountAmount" INTEGER NOT NULL DEFAULT 0,
    "freeDelivery" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "pricing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carts" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "status" "CartStatus" NOT NULL DEFAULT 'ACTIVE',
    "currency" CHAR(3) NOT NULL DEFAULT 'RUB',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cart_items" (
    "id" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "pizzaSizeId" UUID,
    "doughTypeId" UUID,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cart_item_options" (
    "id" UUID NOT NULL,
    "cartItemId" UUID NOT NULL,
    "ingredientId" UUID NOT NULL,
    "action" "OptionAction" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "cart_item_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkout_quotes" (
    "id" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'VALID',
    "currency" CHAR(3) NOT NULL DEFAULT 'RUB',
    "subtotal" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "deliveryFee" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "pricingSnapshot" JSONB NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checkout_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "customerId" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "promotionId" UUID,
    "status" "OrderStatus" NOT NULL DEFAULT 'CREATED',
    "currency" CHAR(3) NOT NULL DEFAULT 'RUB',
    "subtotal" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "deliveryFee" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "customerNameSnapshot" TEXT NOT NULL,
    "customerPhoneSnapshot" TEXT NOT NULL,
    "placedAt" TIMESTAMPTZ(3) NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "productId" UUID,
    "skuSnapshot" TEXT NOT NULL,
    "nameSnapshot" TEXT NOT NULL,
    "kindSnapshot" "ProductKind" NOT NULL,
    "sizeNameSnapshot" TEXT,
    "doughNameSnapshot" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_ingredients" (
    "id" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "ingredientId" UUID,
    "nameSnapshot" TEXT NOT NULL,
    "action" "OptionAction" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "order_item_ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_history" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "fromStatus" "OrderStatus",
    "toStatus" "OrderStatus" NOT NULL,
    "changedById" UUID,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_problems" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "type" "ProblemType" NOT NULL,
    "status" "ProblemStatus" NOT NULL DEFAULT 'OPEN',
    "description" TEXT NOT NULL,
    "reportedById" UUID NOT NULL,
    "resolvedById" UUID,
    "resolution" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "order_problems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'RUB',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT NOT NULL,
    "transactionRef" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "paidAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "PaymentAttemptStatus" NOT NULL,
    "providerRef" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "requestedById" UUID,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "providerRef" TEXT,
    "failureReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_zones" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseFee" INTEGER NOT NULL,
    "minOrderAmount" INTEGER NOT NULL DEFAULT 0,
    "etaMinMinutes" INTEGER NOT NULL,
    "etaMaxMinutes" INTEGER NOT NULL,
    "polygon" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "delivery_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_addresses" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "zoneId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "building" TEXT NOT NULL,
    "apartment" TEXT,
    "entrance" TEXT,
    "comment" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "couriers" (
    "userId" UUID NOT NULL,
    "zoneId" UUID,
    "vehicle" "VehicleType" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "couriers_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "deliveries" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "addressId" UUID NOT NULL,
    "zoneId" UUID NOT NULL,
    "courierId" UUID,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "fee" INTEGER NOT NULL,
    "addressSnapshot" TEXT NOT NULL,
    "recipientNameSnapshot" TEXT NOT NULL,
    "recipientPhoneSnapshot" TEXT NOT NULL,
    "estimatedAt" TIMESTAMPTZ(3),
    "dispatchedAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kitchen_resources" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "KitchenResourceType" NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "kitchen_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kitchen_tasks" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "resourceId" UUID,
    "assignedToId" UUID,
    "status" "KitchenTaskStatus" NOT NULL DEFAULT 'PENDING',
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "kitchen_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_checks" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "taskId" UUID,
    "inspectorId" UUID NOT NULL,
    "status" "QualityCheckStatus" NOT NULL DEFAULT 'PENDING',
    "score" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMPTZ(3),

    CONSTRAINT "quality_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "orderId" UUID,
    "channel" "NotificationChannel" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_delivery_attempts" (
    "id" UUID NOT NULL,
    "notificationId" UUID NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "status" "DeliveryAttemptStatus" NOT NULL,
    "providerMessageId" TEXT,
    "errorMessage" TEXT,
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_delivery_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mathematical_model_configurations" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "mathematical_model_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mathematical_model_versions" (
    "id" UUID NOT NULL,
    "configurationId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "algorithm" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mathematical_model_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_calculation_snapshots" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "modelVersionId" UUID,
    "subtotal" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL,
    "deliveryFee" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "input" JSONB NOT NULL,
    "output" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_calculation_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_time_predictions" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "modelVersionId" UUID,
    "predictedPrepMinutes" INTEGER NOT NULL,
    "predictedDeliveryMinutes" INTEGER NOT NULL,
    "predictedReadyAt" TIMESTAMPTZ(3) NOT NULL,
    "predictedDeliveryAt" TIMESTAMPTZ(3) NOT NULL,
    "confidence" DOUBLE PRECISION,
    "features" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_time_predictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_process_definitions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_process_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "process_execution_events" (
    "id" UUID NOT NULL,
    "definitionId" UUID NOT NULL,
    "orderId" UUID,
    "executionId" UUID NOT NULL,
    "actorId" UUID,
    "eventType" TEXT NOT NULL,
    "fromState" TEXT,
    "toState" TEXT NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "process_execution_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "requestId" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" UUID NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_isActive_idx" ON "users"("role", "isActive");

-- CreateIndex
CREATE INDEX "users_createdAt_idx" ON "users"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "product_categories_slug_key" ON "product_categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "product_categories_name_key" ON "product_categories"("name");

-- CreateIndex
CREATE INDEX "product_categories_isActive_sortOrder_idx" ON "product_categories"("isActive", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "products_sku_key" ON "products"("sku");

-- CreateIndex
CREATE INDEX "products_categoryId_kind_isActive_idx" ON "products"("categoryId", "kind", "isActive");

-- CreateIndex
CREATE INDEX "products_kind_isActive_idx" ON "products"("kind", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "pizza_sizes_code_key" ON "pizza_sizes"("code");

-- CreateIndex
CREATE UNIQUE INDEX "pizza_sizes_name_key" ON "pizza_sizes"("name");

-- CreateIndex
CREATE INDEX "pizza_sizes_isActive_sortOrder_idx" ON "pizza_sizes"("isActive", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "dough_types_code_key" ON "dough_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "dough_types_name_key" ON "dough_types"("name");

-- CreateIndex
CREATE INDEX "dough_types_isActive_idx" ON "dough_types"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ingredients_sku_key" ON "ingredients"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "ingredients_name_key" ON "ingredients"("name");

-- CreateIndex
CREATE INDEX "ingredients_isActive_idx" ON "ingredients"("isActive");

-- CreateIndex
CREATE INDEX "product_ingredients_ingredientId_idx" ON "product_ingredients"("ingredientId");

-- CreateIndex
CREATE INDEX "combo_items_productId_idx" ON "combo_items"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_code_key" ON "promotions"("code");

-- CreateIndex
CREATE INDEX "promotions_isActive_startsAt_endsAt_idx" ON "promotions"("isActive", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "pricing_rules_promotionId_idx" ON "pricing_rules"("promotionId");

-- CreateIndex
CREATE INDEX "pricing_rules_categoryId_productId_idx" ON "pricing_rules"("categoryId", "productId");

-- CreateIndex
CREATE INDEX "carts_customerId_status_updatedAt_idx" ON "carts"("customerId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "carts_status_updatedAt_idx" ON "carts"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "cart_items_cartId_idx" ON "cart_items"("cartId");

-- CreateIndex
CREATE INDEX "cart_items_productId_idx" ON "cart_items"("productId");

-- CreateIndex
CREATE INDEX "cart_item_options_ingredientId_idx" ON "cart_item_options"("ingredientId");

-- CreateIndex
CREATE UNIQUE INDEX "cart_item_options_cartItemId_ingredientId_action_key" ON "cart_item_options"("cartItemId", "ingredientId", "action");

-- CreateIndex
CREATE INDEX "checkout_quotes_cartId_createdAt_idx" ON "checkout_quotes"("cartId", "createdAt");

-- CreateIndex
CREATE INDEX "checkout_quotes_status_expiresAt_idx" ON "checkout_quotes"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "orders_number_key" ON "orders"("number");

-- CreateIndex
CREATE UNIQUE INDEX "orders_cartId_key" ON "orders"("cartId");

-- CreateIndex
CREATE UNIQUE INDEX "orders_quoteId_key" ON "orders"("quoteId");

-- CreateIndex
CREATE INDEX "orders_customerId_createdAt_idx" ON "orders"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "orders_status_updatedAt_idx" ON "orders"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "orders_status_createdAt_idx" ON "orders"("status", "createdAt");

-- CreateIndex
CREATE INDEX "orders_createdAt_idx" ON "orders"("createdAt");

-- CreateIndex
CREATE INDEX "order_items_orderId_idx" ON "order_items"("orderId");

-- CreateIndex
CREATE INDEX "order_items_productId_idx" ON "order_items"("productId");

-- CreateIndex
CREATE INDEX "order_item_ingredients_orderItemId_idx" ON "order_item_ingredients"("orderItemId");

-- CreateIndex
CREATE INDEX "order_item_ingredients_ingredientId_idx" ON "order_item_ingredients"("ingredientId");

-- CreateIndex
CREATE INDEX "order_status_history_orderId_createdAt_idx" ON "order_status_history"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "order_status_history_toStatus_createdAt_idx" ON "order_status_history"("toStatus", "createdAt");

-- CreateIndex
CREATE INDEX "order_problems_orderId_createdAt_idx" ON "order_problems"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "order_problems_status_createdAt_idx" ON "order_problems"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payments_orderId_key" ON "payments"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_transactionRef_key" ON "payments"("transactionRef");

-- CreateIndex
CREATE UNIQUE INDEX "payments_idempotencyKey_key" ON "payments"("idempotencyKey");

-- CreateIndex
CREATE INDEX "payments_status_createdAt_idx" ON "payments"("status", "createdAt");

-- CreateIndex
CREATE INDEX "payment_attempts_status_createdAt_idx" ON "payment_attempts"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_paymentId_attemptNo_key" ON "payment_attempts"("paymentId", "attemptNo");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_providerRef_key" ON "refunds"("providerRef");

-- CreateIndex
CREATE INDEX "refunds_paymentId_createdAt_idx" ON "refunds"("paymentId", "createdAt");

-- CreateIndex
CREATE INDEX "refunds_status_createdAt_idx" ON "refunds"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_zones_code_key" ON "delivery_zones"("code");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_zones_name_key" ON "delivery_zones"("name");

-- CreateIndex
CREATE INDEX "delivery_zones_isActive_idx" ON "delivery_zones"("isActive");

-- CreateIndex
CREATE INDEX "delivery_addresses_userId_idx" ON "delivery_addresses"("userId");

-- CreateIndex
CREATE INDEX "delivery_addresses_zoneId_idx" ON "delivery_addresses"("zoneId");

-- CreateIndex
CREATE INDEX "couriers_zoneId_isActive_idx" ON "couriers"("zoneId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_orderId_key" ON "deliveries"("orderId");

-- CreateIndex
CREATE INDEX "deliveries_courierId_status_idx" ON "deliveries"("courierId", "status");

-- CreateIndex
CREATE INDEX "deliveries_zoneId_status_idx" ON "deliveries"("zoneId", "status");

-- CreateIndex
CREATE INDEX "deliveries_status_estimatedAt_idx" ON "deliveries"("status", "estimatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "kitchen_resources_name_key" ON "kitchen_resources"("name");

-- CreateIndex
CREATE INDEX "kitchen_resources_type_isActive_idx" ON "kitchen_resources"("type", "isActive");

-- CreateIndex
CREATE INDEX "kitchen_tasks_orderId_sequence_idx" ON "kitchen_tasks"("orderId", "sequence");

-- CreateIndex
CREATE INDEX "kitchen_tasks_status_resourceId_createdAt_idx" ON "kitchen_tasks"("status", "resourceId", "createdAt");

-- CreateIndex
CREATE INDEX "kitchen_tasks_assignedToId_status_idx" ON "kitchen_tasks"("assignedToId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "quality_checks_taskId_key" ON "quality_checks"("taskId");

-- CreateIndex
CREATE INDEX "quality_checks_orderId_createdAt_idx" ON "quality_checks"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "quality_checks_status_createdAt_idx" ON "quality_checks"("status", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_status_createdAt_idx" ON "notifications"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_orderId_createdAt_idx" ON "notifications"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "notification_delivery_attempts_status_attemptedAt_idx" ON "notification_delivery_attempts"("status", "attemptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "notification_delivery_attempts_notificationId_attemptNo_key" ON "notification_delivery_attempts"("notificationId", "attemptNo");

-- CreateIndex
CREATE UNIQUE INDEX "mathematical_model_configurations_code_key" ON "mathematical_model_configurations"("code");

-- CreateIndex
CREATE INDEX "mathematical_model_configurations_isActive_idx" ON "mathematical_model_configurations"("isActive");

-- CreateIndex
CREATE INDEX "mathematical_model_versions_isActive_validFrom_idx" ON "mathematical_model_versions"("isActive", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "mathematical_model_versions_configurationId_version_key" ON "mathematical_model_versions"("configurationId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "order_calculation_snapshots_orderId_key" ON "order_calculation_snapshots"("orderId");

-- CreateIndex
CREATE INDEX "order_calculation_snapshots_modelVersionId_createdAt_idx" ON "order_calculation_snapshots"("modelVersionId", "createdAt");

-- CreateIndex
CREATE INDEX "order_time_predictions_orderId_createdAt_idx" ON "order_time_predictions"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "order_time_predictions_predictedDeliveryAt_idx" ON "order_time_predictions"("predictedDeliveryAt");

-- CreateIndex
CREATE INDEX "business_process_definitions_isActive_idx" ON "business_process_definitions"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "business_process_definitions_code_version_key" ON "business_process_definitions"("code", "version");

-- CreateIndex
CREATE INDEX "process_execution_events_executionId_createdAt_idx" ON "process_execution_events"("executionId", "createdAt");

-- CreateIndex
CREATE INDEX "process_execution_events_orderId_createdAt_idx" ON "process_execution_events"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "process_execution_events_definitionId_createdAt_idx" ON "process_execution_events"("definitionId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_createdAt_idx" ON "audit_logs"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_createdAt_idx" ON "audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "idempotency_records_expiresAt_idx" ON "idempotency_records"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_scope_key_key" ON "idempotency_records"("scope", "key");

-- CreateIndex
CREATE INDEX "outbox_events_status_availableAt_idx" ON "outbox_events"("status", "availableAt");

-- CreateIndex
CREATE INDEX "outbox_events_aggregateType_aggregateId_createdAt_idx" ON "outbox_events"("aggregateType", "aggregateId", "createdAt");

-- AddForeignKey
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "product_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_ingredients" ADD CONSTRAINT "product_ingredients_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_ingredients" ADD CONSTRAINT "product_ingredients_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "combos" ADD CONSTRAINT "combos_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "combo_items" ADD CONSTRAINT "combo_items_comboId_fkey" FOREIGN KEY ("comboId") REFERENCES "combos"("productId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "combo_items" ADD CONSTRAINT "combo_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "product_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_pizzaSizeId_fkey" FOREIGN KEY ("pizzaSizeId") REFERENCES "pizza_sizes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_doughTypeId_fkey" FOREIGN KEY ("doughTypeId") REFERENCES "dough_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_item_options" ADD CONSTRAINT "cart_item_options_cartItemId_fkey" FOREIGN KEY ("cartItemId") REFERENCES "cart_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_item_options" ADD CONSTRAINT "cart_item_options_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_quotes" ADD CONSTRAINT "checkout_quotes_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "carts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "checkout_quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "promotions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_ingredients" ADD CONSTRAINT "order_item_ingredients_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_ingredients" ADD CONSTRAINT "order_item_ingredients_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ingredients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_problems" ADD CONSTRAINT "order_problems_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_problems" ADD CONSTRAINT "order_problems_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_problems" ADD CONSTRAINT "order_problems_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "delivery_zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "couriers" ADD CONSTRAINT "couriers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "couriers" ADD CONSTRAINT "couriers_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "delivery_zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_addressId_fkey" FOREIGN KEY ("addressId") REFERENCES "delivery_addresses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "delivery_zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "couriers"("userId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kitchen_tasks" ADD CONSTRAINT "kitchen_tasks_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kitchen_tasks" ADD CONSTRAINT "kitchen_tasks_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "kitchen_resources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kitchen_tasks" ADD CONSTRAINT "kitchen_tasks_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "kitchen_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery_attempts" ADD CONSTRAINT "notification_delivery_attempts_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mathematical_model_versions" ADD CONSTRAINT "mathematical_model_versions_configurationId_fkey" FOREIGN KEY ("configurationId") REFERENCES "mathematical_model_configurations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_calculation_snapshots" ADD CONSTRAINT "order_calculation_snapshots_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_calculation_snapshots" ADD CONSTRAINT "order_calculation_snapshots_modelVersionId_fkey" FOREIGN KEY ("modelVersionId") REFERENCES "mathematical_model_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_time_predictions" ADD CONSTRAINT "order_time_predictions_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_time_predictions" ADD CONSTRAINT "order_time_predictions_modelVersionId_fkey" FOREIGN KEY ("modelVersionId") REFERENCES "mathematical_model_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process_execution_events" ADD CONSTRAINT "process_execution_events_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "business_process_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process_execution_events" ADD CONSTRAINT "process_execution_events_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process_execution_events" ADD CONSTRAINT "process_execution_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Domain invariants not expressible in Prisma Schema Language.
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_loyalty_points_nonnegative" CHECK ("loyaltyPoints" >= 0);
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_sort_order_nonnegative" CHECK ("sortOrder" >= 0);
ALTER TABLE "products" ADD CONSTRAINT "products_base_price_nonnegative" CHECK ("basePrice" >= 0);
ALTER TABLE "pizza_sizes" ADD CONSTRAINT "pizza_sizes_diameter_positive" CHECK ("diameterCm" > 0);
ALTER TABLE "pizza_sizes" ADD CONSTRAINT "pizza_sizes_multiplier_positive" CHECK ("priceMultiplierBps" > 0);
ALTER TABLE "pizza_sizes" ADD CONSTRAINT "pizza_sizes_sort_order_nonnegative" CHECK ("sortOrder" >= 0);
ALTER TABLE "dough_types" ADD CONSTRAINT "dough_types_price_delta_nonnegative" CHECK ("priceDelta" >= 0);
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_extra_price_nonnegative" CHECK ("extraPrice" >= 0);
ALTER TABLE "product_ingredients" ADD CONSTRAINT "product_ingredients_extra_price_nonnegative" CHECK ("extraPrice" >= 0);
ALTER TABLE "combo_items" ADD CONSTRAINT "combo_items_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_value_nonnegative" CHECK ("value" >= 0);
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_date_range_valid" CHECK ("endsAt" > "startsAt");
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_min_order_nonnegative" CHECK ("minOrderAmount" >= 0);
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_percent_valid" CHECK ("discountPercentBps" BETWEEN 0 AND 10000);
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_discount_nonnegative" CHECK ("discountAmount" >= 0);
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_unit_price_nonnegative" CHECK ("unitPrice" >= 0);
ALTER TABLE "cart_item_options" ADD CONSTRAINT "cart_item_options_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "cart_item_options" ADD CONSTRAINT "cart_item_options_unit_price_nonnegative" CHECK ("unitPrice" >= 0);
ALTER TABLE "checkout_quotes" ADD CONSTRAINT "checkout_quotes_amounts_nonnegative" CHECK ("subtotal" >= 0 AND "discount" >= 0 AND "deliveryFee" >= 0 AND "total" >= 0);
ALTER TABLE "checkout_quotes" ADD CONSTRAINT "checkout_quotes_total_consistent" CHECK ("total" = "subtotal" - "discount" + "deliveryFee" AND "discount" <= "subtotal");
ALTER TABLE "orders" ADD CONSTRAINT "orders_amounts_nonnegative" CHECK ("subtotal" >= 0 AND "discount" >= 0 AND "deliveryFee" >= 0 AND "total" >= 0);
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_consistent" CHECK ("total" = "subtotal" - "discount" + "deliveryFee" AND "discount" <= "subtotal");
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_amounts_nonnegative" CHECK ("unitPrice" >= 0 AND "discount" >= 0 AND "total" >= 0);
ALTER TABLE "order_item_ingredients" ADD CONSTRAINT "order_item_ingredients_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "order_item_ingredients" ADD CONSTRAINT "order_item_ingredients_amounts_nonnegative" CHECK ("unitPrice" >= 0 AND "total" >= 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_nonnegative" CHECK ("amount" >= 0);
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_number_positive" CHECK ("attemptNo" > 0);
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_amount_nonnegative" CHECK ("amount" >= 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zones_amounts_nonnegative" CHECK ("baseFee" >= 0 AND "minOrderAmount" >= 0);
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zones_eta_valid" CHECK ("etaMinMinutes" >= 0 AND "etaMaxMinutes" >= "etaMinMinutes");
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_latitude_valid" CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90);
ALTER TABLE "delivery_addresses" ADD CONSTRAINT "delivery_addresses_longitude_valid" CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180);
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_fee_nonnegative" CHECK ("fee" >= 0);
ALTER TABLE "kitchen_resources" ADD CONSTRAINT "kitchen_resources_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "kitchen_tasks" ADD CONSTRAINT "kitchen_tasks_sequence_positive" CHECK ("sequence" > 0);
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_score_valid" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 100);
ALTER TABLE "notification_delivery_attempts" ADD CONSTRAINT "notification_delivery_attempts_number_positive" CHECK ("attemptNo" > 0);
ALTER TABLE "mathematical_model_versions" ADD CONSTRAINT "mathematical_model_versions_version_positive" CHECK ("version" > 0);
ALTER TABLE "mathematical_model_versions" ADD CONSTRAINT "mathematical_model_versions_validity_range" CHECK ("validTo" IS NULL OR "validTo" > "validFrom");
ALTER TABLE "order_calculation_snapshots" ADD CONSTRAINT "order_calculation_snapshots_amounts_nonnegative" CHECK ("subtotal" >= 0 AND "discount" >= 0 AND "deliveryFee" >= 0 AND "total" >= 0);
ALTER TABLE "order_calculation_snapshots" ADD CONSTRAINT "order_calculation_snapshots_total_consistent" CHECK ("total" = "subtotal" - "discount" + "deliveryFee" AND "discount" <= "subtotal");
ALTER TABLE "order_time_predictions" ADD CONSTRAINT "order_time_predictions_minutes_nonnegative" CHECK ("predictedPrepMinutes" >= 0 AND "predictedDeliveryMinutes" >= 0);
ALTER TABLE "order_time_predictions" ADD CONSTRAINT "order_time_predictions_confidence_valid" CHECK ("confidence" IS NULL OR "confidence" BETWEEN 0 AND 1);
ALTER TABLE "business_process_definitions" ADD CONSTRAINT "business_process_definitions_version_positive" CHECK ("version" > 0);
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_response_status_valid" CHECK ("responseStatus" IS NULL OR "responseStatus" BETWEEN 100 AND 599);
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_attempts_nonnegative" CHECK ("attempts" >= 0);

-- Optimistic-lock versions are one-based on every versioned aggregate.
ALTER TABLE "users" ADD CONSTRAINT "users_version_positive" CHECK ("version" > 0);
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_version_positive" CHECK ("version" > 0);
ALTER TABLE "products" ADD CONSTRAINT "products_version_positive" CHECK ("version" > 0);
ALTER TABLE "combos" ADD CONSTRAINT "combos_version_positive" CHECK ("version" > 0);
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_version_positive" CHECK ("version" > 0);
ALTER TABLE "carts" ADD CONSTRAINT "carts_version_positive" CHECK ("version" > 0);
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_version_positive" CHECK ("version" > 0);
ALTER TABLE "checkout_quotes" ADD CONSTRAINT "checkout_quotes_version_positive" CHECK ("version" > 0);
ALTER TABLE "orders" ADD CONSTRAINT "orders_version_positive" CHECK ("version" > 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_version_positive" CHECK ("version" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_version_positive" CHECK ("version" > 0);
ALTER TABLE "couriers" ADD CONSTRAINT "couriers_version_positive" CHECK ("version" > 0);
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_version_positive" CHECK ("version" > 0);
ALTER TABLE "kitchen_tasks" ADD CONSTRAINT "kitchen_tasks_version_positive" CHECK ("version" > 0);
