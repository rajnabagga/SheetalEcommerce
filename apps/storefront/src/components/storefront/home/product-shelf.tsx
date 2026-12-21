import { ProductGrid } from "@/components/storefront/product-grid";
import { SectionHeading } from "@/components/storefront/section-heading";
import type { Product } from "@/lib/products";

export function ProductShelf({
  eyebrow,
  title,
  description,
  linkLabel,
  href = "/products",
  products,
  tone = "plain",
}: {
  eyebrow: string;
  title: string;
  description?: string;
  linkLabel: string;
  href?: string;
  products: Product[];
  tone?: "plain" | "white" | "muted";
}) {
  const sectionTone = {
    plain: "mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-20 lg:px-12 lg:py-24",
    white: "bg-white px-5 py-16 sm:px-8 sm:py-20 lg:px-12 lg:py-24",
    muted: "bg-[#f0eee8] px-5 py-16 sm:px-8 sm:py-20 lg:px-12 lg:py-24",
  }[tone];

  return (
    <section className={sectionTone}>
      <div className={tone === "plain" ? "" : "mx-auto max-w-[1320px]"}>
        <SectionHeading
          eyebrow={eyebrow}
          title={title}
          description={description}
          link={{ label: linkLabel, href }}
        />
        <div className="mt-8 sm:mt-10">
          <ProductGrid products={products} />
        </div>
      </div>
    </section>
  );
}
