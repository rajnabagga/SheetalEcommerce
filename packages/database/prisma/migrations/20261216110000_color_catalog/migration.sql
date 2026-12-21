CREATE TABLE "catalog_colors" (
  "id" UUID NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "name_key" VARCHAR(255) NOT NULL,
  "hex" VARCHAR(7),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "catalog_colors_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "catalog_colors_name_key_key" ON "catalog_colors"("name_key");

INSERT INTO "catalog_colors" ("id", "name", "name_key", "hex", "updated_at")
SELECT gen_random_uuid(), name, lower(name), hex, CURRENT_TIMESTAMP
FROM (VALUES
  ('Black', '#000000'), ('Blue', '#1B20B1'), ('Bottle Green', '#40633B'),
  ('Crimson Red', '#B91C1C'), ('Fuchsia Pink', '#FF007F'), ('Green', '#00FA60'),
  ('Light Green', '#A3E09E'), ('Light Pink', '#FEE0FF'), ('Maroon', '#650101'),
  ('Multicolor', '#333333'), ('Mustard Yellow', '#A38800'), ('Navy', '#254298'),
  ('Navy Blue', '#000080'), ('Orange', '#F97934'), ('Pink', '#FF00A2'),
  ('White', '#FFFFFF'), ('Red', '#FF0000'), ('Yellow', '#FFFF00'),
  ('Purple', '#800080'), ('Brown', '#8B4513'), ('Beige', '#F5F5DC')
) AS defaults(name, hex);

INSERT INTO "catalog_colors" ("id", "name", "name_key", "updated_at")
SELECT gen_random_uuid(), min(name), name_key, CURRENT_TIMESTAMP
FROM (
  SELECT btrim(value.value) AS name, lower(btrim(value.value)) AS name_key
  FROM "attribute_values" AS value
  JOIN "product_attributes" AS attribute ON attribute.id = value.product_attribute_id
  WHERE attribute.key = 'color' AND btrim(value.value) <> ''
  UNION ALL
  SELECT btrim(color), lower(btrim(color))
  FROM "product_images"
  WHERE color IS NOT NULL AND btrim(color) <> ''
) AS existing
GROUP BY name_key
ON CONFLICT ("name_key") DO NOTHING;

UPDATE "product_variants" AS variant
SET "name" = left(concat_ws(' / ', color.name, NULLIF(btrim(size_value.value), '')), 180),
    "updated_at" = CURRENT_TIMESTAMP
FROM "attribute_values" AS value
JOIN "product_attributes" AS attribute ON attribute.id = value.product_attribute_id
JOIN "catalog_colors" AS color ON color.name_key = lower(btrim(value.value))
LEFT JOIN LATERAL (
  SELECT size.value FROM "attribute_values" AS size
  JOIN "product_attributes" AS size_attribute ON size_attribute.id = size.product_attribute_id
  WHERE size.variant_id = value.variant_id AND size_attribute.key = 'size'
  LIMIT 1
) AS size_value ON true
WHERE attribute.key = 'color' AND variant.id = value.variant_id
  AND variant.name = left(concat_ws(' / ', NULLIF(btrim(value.value), ''), NULLIF(btrim(size_value.value), '')), 180)
  AND value.value <> color.name;

UPDATE "attribute_values" AS value
SET "value" = color.name, "updated_at" = CURRENT_TIMESTAMP
FROM "product_attributes" AS attribute, "catalog_colors" AS color
WHERE attribute.id = value.product_attribute_id AND attribute.key = 'color'
  AND lower(btrim(value.value)) = color.name_key AND value.value <> color.name;

UPDATE "product_images" AS image
SET "color" = color.name, "updated_at" = CURRENT_TIMESTAMP
FROM "catalog_colors" AS color
WHERE image.color IS NOT NULL AND lower(btrim(image.color)) = color.name_key
  AND image.color <> color.name;
