ALTER TABLE "orders"
  ADD COLUMN "cod_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "checkout_provider" "payment_provider";
