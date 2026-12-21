BEGIN;

ALTER TABLE "abandoned_cart_deliveries"
  ADD COLUMN "delay_hours" INTEGER,
  DROP CONSTRAINT "abandoned_cart_deliveries_user_id_revision_key";

CREATE UNIQUE INDEX "abandoned_cart_deliveries_user_id_revision_delay_hours_key"
  ON "abandoned_cart_deliveries"("user_id", "revision", "delay_hours");

COMMIT;
