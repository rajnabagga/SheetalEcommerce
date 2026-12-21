"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { storefrontProductPath } from "@sheetal/shared";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCartConfirmationStore, useCartStore } from "@/lib/cart-store";
import type { CatalogProduct } from "@/lib/catalog-product";
import { apiGet, StorefrontApiError } from "@/lib/storefront-api";
import { useWishlistStore } from "@/lib/wishlist-store";
import { formatPrice, type Product } from "@/lib/products";
import { canAddVariant, checkVariantStock, stockCheckErrorMessage, stockLimitMessage } from "@/lib/variant-stock";

function SavedProduct({ slug }: { slug: string }) {
  const [product, setProduct] = useState<CatalogProduct | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">(
    "loading",
  );
  const remove = useWishlistStore((state) => state.remove);
  const addItem = useCartStore((state) => state.addItem);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const checkingRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    let active = true;
    apiGet<CatalogProduct>(`/products/${encodeURIComponent(slug)}`)
      .then((data) => {
        if (active) {
          setProduct(data);
          setStatus("ready");
        }
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof StorefrontApiError && caught.status === 404)
          setStatus("missing");
        else {
          console.error("Could not load saved product:", caught);
          setStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (status === "loading")
    return (
      <div role="status" className="aspect-[4/5] animate-pulse bg-[#f0eee8]">
        <span className="sr-only">Loading saved product</span>
      </div>
    );
  if (status === "missing") {
    return (
      <div className="border border-[#e9e6de] p-4 text-sm">
        This product is no longer available.
        <button
          type="button"
          onClick={() => remove(slug)}
          className="mt-3 block underline"
        >
          Remove
        </button>
      </div>
    );
  }
  if (status === "error" || !product)
    return (
      <p role="alert" className="text-sm text-red-700">
        This saved product could not be loaded. Please try again later.
      </p>
    );
  const image = product.images.find((item) => item.isPrimary) ?? product.images[0];
  const href = storefrontProductPath(product);
  const price = Number(product.price);
  const compareAt = product.compareAtPrice === null ? null : Number(product.compareAtPrice);
  const discount =
    compareAt !== null && compareAt > price
      ? Math.round(((compareAt - price) / compareAt) * 100)
      : null;
  const soldOut =
    product.variants.length === 0 || product.variants.every((v) => !v.inStock);
  const singleVariant = product.variants.length === 1 ? product.variants[0] : null;

  async function addToCart() {
    if (!singleVariant) {
      router.push(href);
      return;
    }
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    setNotice("");
    try {
      const stock = await checkVariantStock(product!.slug, singleVariant.id, undefined);
      if (!canAddVariant(product!.slug, stock, 1)) {
        setNotice(stockLimitMessage(stock.limit));
        return;
      }
      const cartProduct: Product = {
        id: product!.slug,
        name: product!.name,
        category: product!.categories[0]?.category.name ?? "",
        description: product!.description ?? "",
        price: Number(singleVariant.priceOverride ?? product!.price),
        compareAtPrice: compareAt ?? undefined,
        color: "",
        image: image?.url ?? "",
        imageAlt: image?.altText ?? product!.name,
        rating: 0,
        reviewCount: 0,
      };
      addItem(cartProduct, undefined, singleVariant.id, 1);
      useCartConfirmationStore.getState().show(product!.name);
    } catch (error) {
      console.error("Could not check variant stock:", error);
      setNotice(stockCheckErrorMessage(error));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }

  const actionClass =
    "mt-6 inline-block self-start border-b border-[#111] pb-1.5 pr-8 text-xs uppercase tracking-wide text-[#111] hover:opacity-70";

  return (
    <article className="flex flex-col">
      <div className="relative">
        <Link href={href} className="block">
          <div className="aspect-[3/4] overflow-hidden rounded-md bg-[#eeeae2]">
            {image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={image.url}
                alt={image.altText ?? product.name}
                className="h-full w-full object-cover"
              />
            )}
          </div>
        </Link>
        {soldOut && (
          <span className="absolute left-0 top-0 rounded-br-md rounded-tl-md bg-[#e00000] px-2.5 py-1.5 text-xs font-bold uppercase text-white">
            Sold out
          </span>
        )}
        <button
          type="button"
          aria-label={`Remove ${product.name} from wishlist`}
          onClick={() => remove(slug)}
          className="absolute right-4 top-4 flex size-10 items-center justify-center rounded-full border border-[#e4d29a] bg-white/10 text-[#e4d29a] backdrop-blur-sm hover:bg-white/30"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <Link href={href} className="mt-5 text-xl leading-8 text-[#111]">
        {product.name}
      </Link>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-3 text-lg text-[#111]">
        <span>{formatPrice(price)}</span>
        {discount !== null && compareAt !== null && (
          <>
            <span className="text-base text-[#6b7280] line-through">
              {formatPrice(compareAt)}
            </span>
            <span className="text-[#7a5a14]">{discount}% OFF</span>
          </>
        )}
      </p>
      {soldOut ? (
        <Link href={href} className={actionClass}>
          View details
        </Link>
      ) : (
        <button type="button" disabled={checking} onClick={() => void addToCart()} className={`${actionClass} text-left disabled:opacity-50`}>
          {checking ? "Checking stock..." : "Add to cart"}
        </button>
      )}
      {notice && <p role="status" className="mt-2 text-sm text-red-700">{notice}</p>}
    </article>
  );
}

export function WishlistPage() {
  const [ready, setReady] = useState(false);
  const productIds = useWishlistStore((state) => state.productIds);

  useEffect(() => {
    void useWishlistStore.persist.rehydrate().then(() => setReady(true));
  }, []);

  if (!ready) {
    return (
      <div
        aria-label="Loading saved pieces"
        className="grid grid-cols-2 gap-4 sm:grid-cols-4"
      >
        {Array.from({ length: 4 }, (_, index) => (
          <div className="aspect-[4/5] animate-pulse bg-[#f0eee8]" key={index} />
        ))}
      </div>
    );
  }

  if (productIds.length === 0) {
    return (
      <div className="py-16 text-center">
        <h2 className="font-[var(--font-heading)] text-3xl text-[#35483a]">
          Keep the good ones close.
        </h2>
        <p className="mt-2 text-sm text-[#77776f]">
          Save a piece you love and it’ll be waiting here.
        </p>
        <Link
          className="mt-6 inline-flex min-h-12 items-center justify-center bg-[#35483a] px-6 text-[10px] font-medium uppercase tracking-[0.14em] text-white hover:bg-[#26372a]"
          href="/products"
        >
          Explore pieces
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
      {productIds.map((id) => (
        <SavedProduct key={id} slug={id} />
      ))}
    </div>
  );
}
