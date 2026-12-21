import { cache } from "react";
import { headers } from "next/headers";
import { CatalogProductDetails } from "@/components/storefront/catalog-product-details";
import type { CatalogProduct } from "@/lib/catalog-product";
import { buildProductSeo } from "@/lib/product-seo";
import { apiBaseUrl } from "@/lib/api-base-url";

export const loadCatalogProduct = cache(async (slug: string, lookup: "legacy" | "url") => {
  const suffix = lookup === "url" ? "?lookup=url" : "";
  const response = await fetch(`${apiBaseUrl}/products/${encodeURIComponent(slug)}${suffix}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not load product (${response.status}).`);
  const envelope: { data: CatalogProduct } = await response.json();
  if (!envelope.data) throw new Error("The commerce service returned an invalid product.");
  return envelope.data;
});

export function productMetadata(product: CatalogProduct) {
  return buildProductSeo(product, apiBaseUrl).metadata;
}

export async function ProductPageContent({ product }: { product: CatalogProduct }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const { jsonLd } = buildProductSeo(product, apiBaseUrl);
  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: jsonLd }}
        />
      )}
      <CatalogProductDetails key={product.id} product={product} />
    </>
  );
}

export function productPathWithQuery(
  path: string,
  query: Record<string, string | string[] | undefined>,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") params.append(key, value);
    else if (Array.isArray(value)) value.forEach((item) => params.append(key, item));
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}
