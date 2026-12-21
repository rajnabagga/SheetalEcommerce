import type { Metadata } from "next";
import type { CatalogProduct } from "./catalog-product";

type ProductSeoData = Pick<
  CatalogProduct,
  | "slug"
  | "name"
  | "description"
  | "seoTitle"
  | "seoDescription"
  | "seoKeywords"
  | "canonicalUrl"
  | "hasOgImage"
  | "productSchemaEnabled"
  | "images"
  | "variants"
  | "price"
  | "currency"
>;

export function buildProductSeo(product: ProductSeoData, apiBase: string) {
  const imageUrl = `${apiBase.replace(/\/$/, "")}/products/${encodeURIComponent(product.slug)}/og-image`;
  const metadata: Metadata = {
    title: product.seoTitle || `${product.name} | Sheetal`,
    description: product.seoDescription || product.description || undefined,
    ...(product.seoKeywords ? { keywords: product.seoKeywords } : {}),
    ...(product.canonicalUrl
      ? { alternates: { canonical: product.canonicalUrl } }
      : {}),
    ...(product.hasOgImage ? { openGraph: { images: [imageUrl] } } : {}),
  };
  if (!product.productSchemaEnabled) return { metadata, jsonLd: null };
  const images = product.hasOgImage
    ? [imageUrl]
    : product.images
        .map((image) => image.url)
        .filter((url) => /^https?:\/\//i.test(url));
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    ...(product.description ? { description: product.description } : {}),
    ...(images.length ? { image: images } : {}),
    ...(product.variants.length
      ? {
          offers: product.variants.map((variant) => ({
            "@type": "Offer",
            price: variant.priceOverride ?? product.price,
            priceCurrency: product.currency,
            availability: variant.inStock
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
            ...(product.canonicalUrl ? { url: product.canonicalUrl } : {}),
          })),
        }
      : {}),
  };
  return { metadata, jsonLd: JSON.stringify(jsonLd).replace(/</g, "\\u003c") };
}
