ALTER TABLE "payment_attempts" ADD COLUMN "operationKey" TEXT,
ADD COLUMN "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "payment_attempts_operationKey_key" ON "payment_attempts"("operationKey");
