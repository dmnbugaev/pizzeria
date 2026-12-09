-- AlterTable
ALTER TABLE "delivery_zones" ADD COLUMN     "freeDeliveryThreshold" INTEGER,
ADD COLUMN     "maxDistanceKm" DOUBLE PRECISION NOT NULL DEFAULT 10,
ADD COLUMN     "perKmRate" INTEGER NOT NULL DEFAULT 5000,
ADD COLUMN     "supportedAddresses" JSONB;
