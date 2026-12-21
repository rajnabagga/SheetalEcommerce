BEGIN;

ALTER TABLE "products" ADD COLUMN "url_slug" VARCHAR(260);

WITH names AS (
  SELECT
    "id",
    "created_at",
    trim(both '-' FROM left(
      regexp_replace(lower("name"), '[^a-z0-9]+', '-', 'g'), 200
    )) AS base
  FROM "products"
), ranked AS (
  SELECT
    "id",
    base,
    row_number() OVER (PARTITION BY base ORDER BY "created_at", "id") AS position
  FROM names
)
UPDATE "products" AS product
SET "url_slug" = CASE
  WHEN ranked.base = '' THEN 'product--' || product."id"::text
  WHEN ranked.position = 1 THEN ranked.base
  ELSE ranked.base || '--' || product."id"::text
END
FROM ranked
WHERE product."id" = ranked."id";

ALTER TABLE "products" ALTER COLUMN "url_slug" SET NOT NULL;
CREATE UNIQUE INDEX "products_url_slug_key" ON "products"("url_slug");

COMMIT;
