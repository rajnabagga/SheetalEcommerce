import Link from "next/link";
import { storefrontProductPath } from "@sheetal/shared";
import type { CatalogProduct } from "@/lib/catalog-product";
import { formatPrice } from "@/lib/products";

export type RelatedProduct = CatalogProduct["similarProducts"][number]["similarProduct"];

export function RelatedProductCard({ item }: { item: RelatedProduct }) {
  const image = item.images.find((candidate) => candidate.isPrimary) ?? item.images[0];
  return (
    <Link href={storefrontProductPath(item)} className="block">
      <div className="aspect-[4/5] bg-[#eeeae2]">
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image.url}
            alt={image.altText ?? item.name}
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <p className="mt-2 text-sm font-medium">{item.name}</p>
      <p className="mt-1 text-sm">{formatPrice(Number(item.price))}</p>
    </Link>
  );
}
