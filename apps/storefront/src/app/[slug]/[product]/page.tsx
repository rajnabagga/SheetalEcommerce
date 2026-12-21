import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { storefrontProductPath } from "@sheetal/shared";
import { loadCatalogProduct, ProductPageContent, productMetadata, productPathWithQuery } from "@/lib/product-page";

type Props = {
  params: Promise<{ slug: string; product: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { product: slug } = await params;
  const product = await loadCatalogProduct(slug, "url");
  return product ? productMetadata(product) : { title: "Piece not found | Sheetal" };
}

export default async function CategoryProductPage({ params, searchParams }: Props) {
  const { slug: category, product: slug } = await params;
  const product = await loadCatalogProduct(slug, "url");
  if (!product) notFound();
  const path = storefrontProductPath(product);
  if (path !== `/${encodeURIComponent(category)}/${encodeURIComponent(slug)}`)
    permanentRedirect(productPathWithQuery(path, await searchParams));
  return <ProductPageContent product={product} />;
}
