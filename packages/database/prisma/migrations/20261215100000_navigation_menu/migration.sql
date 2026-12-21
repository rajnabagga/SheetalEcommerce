-- AlterTable
ALTER TABLE "categories" ADD COLUMN "show_in_header" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "nav_order" INTEGER NOT NULL DEFAULT 0;

-- Keep the current header order for existing categories.
UPDATE "categories" SET "nav_order" = "sort_order";
