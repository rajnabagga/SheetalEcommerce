"use client";

import { SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { ProductGrid } from "@/components/storefront/product-grid";
import type { Product, ProductCategory } from "@/lib/products";

export function ProductCatalog({
  products,
  activeCategory,
  initialSort = "featured",
}: {
  products: Product[];
  activeCategory?: ProductCategory;
  initialSort?: string;
}) {
  const [sort, setSort] = useState(initialSort);
  const [category, setCategory] = useState<ProductCategory | "All">(
    activeCategory ?? "All",
  );
  const visibleProducts = useMemo(() => {
    const filtered = products.filter(
      (product) => category === "All" || product.category === category,
    );
    if (sort === "price-low") return [...filtered].sort((a, b) => a.price - b.price);
    if (sort === "price-high") return [...filtered].sort((a, b) => b.price - a.price);
    if (sort === "rating") return [...filtered].sort((a, b) => b.rating - a.rating);
    if (sort === "new")
      return [...filtered].sort((a, b) => Number(b.isNew) - Number(a.isNew));
    return filtered;
  }, [category, products, sort]);

  return (
    <>
      <div className="mb-6 flex flex-col justify-between gap-4 border-y border-[#e9e6de] py-4 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2">
          {(["All", "Clothing", "Bags", "Accessories"] as const).map((filter) => (
            <button
              className={`rounded-full border px-4 py-2 text-[10px] font-medium uppercase tracking-[0.11em] transition-colors ${
                category === filter
                  ? "border-[#35483a] bg-[#35483a] text-white"
                  : "border-[#dedbd2] text-[#66675f] hover:border-[#9ba291]"
              }`}
              key={filter}
              type="button"
              aria-pressed={category === filter}
              onClick={() => setCategory(filter)}
            >
              {filter === "All" ? "All pieces" : filter}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-[#696a62]">
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span className="sr-only">Sort products</span>
          <select
            className="min-h-10 bg-transparent pr-2 text-xs outline-none"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="featured">Featured</option>
            <option value="new">New arrivals</option>
            <option value="price-low">Price: low to high</option>
            <option value="price-high">Price: high to low</option>
            <option value="rating">Top rated</option>
          </select>
        </label>
      </div>
      <p className="mb-5 text-xs text-[#85857d]" aria-live="polite">
        {visibleProducts.length} {visibleProducts.length === 1 ? "piece" : "pieces"}
      </p>
      <ProductGrid products={visibleProducts} />
    </>
  );
}
