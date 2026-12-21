ALTER TABLE "products"
  ADD COLUMN "description_html" TEXT,
  ADD COLUMN "material_html" TEXT,
  ADD COLUMN "care_instructions_html" TEXT,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
