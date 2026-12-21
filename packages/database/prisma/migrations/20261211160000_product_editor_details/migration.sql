ALTER TABLE "products"
  ADD COLUMN "material" TEXT,
  ADD COLUMN "care_instructions" TEXT;

CREATE TABLE "product_recommendations" (
  "product_id" UUID NOT NULL,
  "similar_product_id" UUID NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "product_recommendations_pkey" PRIMARY KEY ("product_id", "similar_product_id"),
  CONSTRAINT "product_recommendations_no_self" CHECK ("product_id" <> "similar_product_id"),
  CONSTRAINT "product_recommendations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_recommendations_similar_product_id_fkey" FOREIGN KEY ("similar_product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "product_recommendations_similar_product_id_idx"
  ON "product_recommendations"("similar_product_id");
