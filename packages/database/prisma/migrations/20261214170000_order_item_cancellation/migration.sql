ALTER TABLE "order_items" ADD COLUMN "cancelled_at" TIMESTAMPTZ(6);
ALTER TABLE "order_items" ADD COLUMN "cancellation_reason" VARCHAR(500);
