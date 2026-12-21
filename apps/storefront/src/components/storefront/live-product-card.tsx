"use client";

import { Heart } from "lucide-react";
import { storefrontProductPath, type ProductUrlData } from "@sheetal/shared";
import Link from "next/link";
import { ReviewRating } from "@/components/storefront/review-rating";
import { formatPrice } from "@/lib/products";
import { useWishlistStore } from "@/lib/wishlist-store";

export type LiveProduct = ProductUrlData & {
  id: string;
  slug: string;
  name: string;
  price: string;
  compareAtPrice: string | null;
  reviewSummary: { averageRating: number | null; count: number };
  images: { url: string; altText: string | null; isPrimary: boolean }[];
};

export function LiveProductCard({
  product,
  layout = "grid",
  rounded = false,
}: {
  product: LiveProduct;
  layout?: "grid" | "list";
  rounded?: boolean;
}) {
  const saved = useWishlistStore((state) => state.productIds.includes(product.slug));
  const toggle = useWishlistStore((state) => state.toggle);
  const image = product.images.find((item) => item.isPrimary) ?? product.images[0];
  const href = storefrontProductPath(product);
  const price = Number(product.price);
  const compareAt =
    product.compareAtPrice === null ? null : Number(product.compareAtPrice);
  const discount =
    compareAt !== null && Number.isFinite(compareAt) && compareAt > price
      ? Math.round(((compareAt - price) / compareAt) * 100)
      : null;
  return (
    <article className={layout === "list" ? "flex gap-4 sm:gap-6" : ""}>
      <div
        className={`relative aspect-[4/5] overflow-hidden bg-[#eeeae2] ${rounded ? "rounded-lg" : ""} ${layout === "list" ? "w-28 shrink-0 sm:w-44" : ""}`}
      >
        <Link
          className="absolute inset-0"
          href={href}
          aria-label={`View ${product.name}`}
        >
          {image && (
            // eslint-disable-next-line @next/next/no-img-element -- admin-supplied image
            <img
              src={image.url}
              alt={image.altText ?? product.name}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          )}
        </Link>
        <button
          type="button"
          onClick={() => toggle(product.slug)}
          aria-label={
            saved ? `Remove ${product.name} from wishlist` : `Save ${product.name}`
          }
          aria-pressed={saved}
          className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-[#fbfaf7]/90 text-[#41443e] hover:bg-white"
        >
          <Heart size={17} className={saved ? "fill-[#a36e4d] text-[#a36e4d]" : ""} />
        </button>
      </div>
      <div className={layout === "list" ? "min-w-0 flex-1 py-1" : ""}>
        <h2
          className={`${layout === "list" ? "text-base sm:text-lg" : "mt-3 text-sm"} text-[#2e332d]`}
        >
          <Link href={href} className="hover:underline">
            {product.name}
          </Link>
        </h2>
        <ReviewRating
          {...product.reviewSummary}
          href={`${href}#reviews`}
          variant="card"
        />
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-[#30362f]">
          <span>{formatPrice(price)}</span>
          {discount !== null && compareAt !== null && (
            <>
              <span className="text-[#98a2b3] line-through">
                {formatPrice(compareAt)}
              </span>
              <span className="text-[#bb825b]">[{discount}% OFF]</span>
            </>
          )}
        </p>
        <Link
          href={href}
          className="mt-4 inline-block border-b border-[#202020] pb-2 text-xs uppercase tracking-wide text-[#202020] hover:text-[#8a5a14]"
        >
          View detail
        </Link>
      </div>
    </article>
  );
}
