ALTER TABLE "categories"
  ADD COLUMN "desktop_banner_url" TEXT,
  ADD COLUMN "mobile_banner_url" TEXT,
  ADD COLUMN "banner_headline" VARCHAR(240),
  ADD COLUMN "gst_rate" DECIMAL(5,2),
  ADD COLUMN "hsn_code" VARCHAR(20),
  ADD COLUMN "seo_title" VARCHAR(240),
  ADD COLUMN "seo_description" VARCHAR(500);

CREATE TABLE "category_tags" (
  "id" UUID NOT NULL,
  "category_id" UUID NOT NULL,
  "group_name" VARCHAR(80) NOT NULL,
  "label" VARCHAR(120) NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "category_tags_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "category_tags_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "product_category_tags" (
  "product_id" UUID NOT NULL,
  "tag_id" UUID NOT NULL,
  CONSTRAINT "product_category_tags_pkey" PRIMARY KEY ("product_id", "tag_id"),
  CONSTRAINT "product_category_tags_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_category_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "category_tags"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "category_tags_category_id_sort_order_idx" ON "category_tags"("category_id", "sort_order");
CREATE INDEX "product_category_tags_tag_id_product_id_idx" ON "product_category_tags"("tag_id", "product_id");
