-- AlterTable
ALTER TABLE "notifications" ADD COLUMN "dedupeKey" TEXT;

-- AlterTable
ALTER TABLE "order_status_history" ADD COLUMN "actorRole" TEXT,
ADD COLUMN "metadata" JSONB,
ADD COLUMN "processEventId" TEXT;

-- AlterTable
ALTER TABLE "process_execution_events" ADD COLUMN "elementId" TEXT,
ADD COLUMN "gatewayOutcome" TEXT,
ADD COLUMN "sequenceNo" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "processed_events" (
    "id" UUID NOT NULL,
    "eventId" TEXT NOT NULL,
    "handlerName" TEXT NOT NULL,
    "processedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "processed_events_eventId_handlerName_key" ON "processed_events"("eventId", "handlerName");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_userId_dedupeKey_key" ON "notifications"("userId", "dedupeKey");
