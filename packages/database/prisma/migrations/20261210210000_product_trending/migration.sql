-- AlterTable
ALTER TABLE "products" ADD COLUMN "is_trending" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "products_is_trending_status_deleted_at_idx" ON "products"("is_trending", "status", "deleted_at");
