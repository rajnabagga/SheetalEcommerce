import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { storefrontProductPath } from "@sheetal/shared";
import { loadCatalogProduct, ProductPageContent, productMetadata, productPathWithQuery } from "@/lib/product-page";

export async function generateMetadata({
  params,
}: PageProps<"/products/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = await loadCatalogProduct(slug, "legacy");
  if (product) return productMetadata(product);
  return { title: "Piece not found | Sheetal" };
}

export default async function ProductDetailsPage({
  params,
  searchParams,
}: PageProps<"/products/[slug]">) {
  const { slug } = await params;
  const product = await loadCatalogProduct(slug, "legacy");
  if (!product) notFound();
  const path = storefrontProductPath(product);
  if (path !== `/products/${encodeURIComponent(slug)}`)
    permanentRedirect(productPathWithQuery(path, await searchParams));
  return <ProductPageContent product={product} />;
}
