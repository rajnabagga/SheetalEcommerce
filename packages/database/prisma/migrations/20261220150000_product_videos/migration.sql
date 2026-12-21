CREATE TABLE "product_videos" (
  "id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "color" VARCHAR(255) NOT NULL,
  "filename" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(20) NOT NULL,
  "content" BYTEA NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_videos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_videos_product_id_fkey" FOREIGN KEY ("product_id")
    REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "product_videos_product_id_created_at_idx"
  ON "product_videos"("product_id", "created_at");
