import { ProductCard } from "@/components/storefront/product-card";
import type { Product } from "@/lib/products";

export function ProductGrid({ products }: { products: Product[] }) {
  if (products.length === 0) {
    return (
      <div className="border border-dashed border-[#d9d6cd] px-6 py-16 text-center">
        <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">
          No pieces found
        </h2>
        <p className="mt-2 text-sm text-[#77776f]">
          Try another search or explore the full collection.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 sm:gap-y-12 lg:grid-cols-4 lg:gap-x-6">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}
