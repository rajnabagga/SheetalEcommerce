import type { Metadata } from "next";
import Link from "next/link";
import { LiveProductCatalog } from "@/components/storefront/live-product-catalog";

export const metadata: Metadata = {
  title: "Shop all pieces | Sheetal",
  description: "Explore considered everyday clothing, bags, and accessories.",
};

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const { sort } = await searchParams;

  return (
    <div>
      <section className="border-b border-[#e9d8bd] px-5 py-8 text-center sm:py-10">
        <h1 className="font-[var(--font-heading)] text-3xl text-[#70450e] sm:text-4xl">
          Shop all
        </h1>
        <nav aria-label="Breadcrumb" className="mt-3 text-sm tracking-[0.12em] text-[#aa9782]">
          <Link href="/" className="hover:text-[#70450e]">Home</Link>
          <span aria-hidden="true" className="mx-3">/</span>
          <span aria-current="page">Shop all</span>
        </nav>
      </section>
      <div className="mx-auto max-w-[1800px] px-5 pb-16 sm:px-8 lg:px-10">
        <LiveProductCatalog initialSort={typeof sort === "string" ? sort : undefined} shopLayout />
      </div>
    </div>
  );
}
