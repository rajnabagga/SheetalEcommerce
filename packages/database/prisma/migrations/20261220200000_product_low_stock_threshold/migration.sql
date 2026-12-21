ALTER TABLE "products"
  ADD COLUMN "low_stock_threshold" INTEGER,
  ADD CONSTRAINT "products_low_stock_threshold_nonnegative"
    CHECK ("low_stock_threshold" IS NULL OR "low_stock_threshold" >= 0);
