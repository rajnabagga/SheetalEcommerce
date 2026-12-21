-- Unordered products retain the existing newest-first fallback until reordered.
ALTER TABLE "products" ADD COLUMN "sort_order" INTEGER;
