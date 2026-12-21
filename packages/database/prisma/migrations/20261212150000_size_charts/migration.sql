CREATE TABLE "size_charts" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "columns" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "size_charts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "size_charts_name_key" ON "size_charts"("name");
ALTER TABLE "categories" ADD COLUMN "size_chart_id" UUID;
CREATE INDEX "categories_size_chart_id_idx" ON "categories"("size_chart_id");
ALTER TABLE "categories" ADD CONSTRAINT "categories_size_chart_id_fkey"
  FOREIGN KEY ("size_chart_id") REFERENCES "size_charts"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
