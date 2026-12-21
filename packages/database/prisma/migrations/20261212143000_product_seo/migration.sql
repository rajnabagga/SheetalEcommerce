ALTER TABLE "products"
  ADD COLUMN "seo_keywords" VARCHAR(500),
  ADD COLUMN "canonical_url" VARCHAR(2048),
  ADD COLUMN "og_image" TEXT,
  ADD COLUMN "product_schema_enabled" BOOLEAN NOT NULL DEFAULT false;
