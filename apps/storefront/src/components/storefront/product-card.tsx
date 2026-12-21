"use client";

import Image from "next/image";
import Link from "next/link";
import { Check, Heart, Plus, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCartConfirmationStore, useCartStore } from "@/lib/cart-store";
import { formatPrice, type Product } from "@/lib/products";
import { useWishlistStore } from "@/lib/wishlist-store";
import { canAddVariant, checkVariantStock, stockCheckErrorMessage, stockLimitMessage } from "@/lib/variant-stock";

export function ProductCard({ product }: { product: Product }) {
  const [added, setAdded] = useState(false);
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const addItem = useCartStore((state) => state.addItem);
  const isSaved = useWishlistStore((state) => state.productIds.includes(product.id));
  const toggleSaved = useWishlistStore((state) => state.toggle);
  const hasSizes = product.category === "Clothing";
  const actionClassName =
    "absolute bottom-3 left-3 right-3 flex h-11 translate-y-1 items-center justify-center gap-2 bg-[#fbfaf7]/95 text-[10px] font-medium uppercase tracking-[0.13em] text-[#35483a] opacity-0 shadow-sm transition-all duration-300 hover:bg-[#35483a] hover:text-white focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100 max-sm:translate-y-0 max-sm:opacity-100";

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(false), 1300);
    return () => window.clearTimeout(timer);
  }, [added]);

  async function addToBag() {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    setNotice("");
    try {
      const stock = await checkVariantStock(product.id, undefined, undefined);
      if (!canAddVariant(product.id, stock, 1)) {
        setNotice(stockLimitMessage(stock.limit));
        return;
      }
      addItem(product, undefined, stock.variantId);
      useCartConfirmationStore.getState().show(product.name);
      setAdded(true);
    } catch (error) {
      console.error("Could not check variant stock:", error);
      setNotice(stockCheckErrorMessage(error));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }

  return (
    <article className="group min-w-0">
      <div className="relative aspect-[4/5] overflow-hidden bg-[#eeeae2]">
        <Link
          className="absolute inset-0"
          href={`/products/${product.id}`}
          aria-label={`View ${product.name}`}
        >
          <Image
            src={product.image}
            alt={product.imageAlt}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
          />
        </Link>
        {(product.tag || product.isNew) && (
          <span className="absolute left-3 top-3 bg-[#fbfaf7] px-2.5 py-1.5 text-[9px] font-medium uppercase tracking-[0.12em] text-[#54574f]">
            {product.tag ?? "Just arrived"}
          </span>
        )}
        <button
          type="button"
          onClick={() => toggleSaved(product.id)}
          aria-label={
            isSaved ? `Remove ${product.name} from wishlist` : `Save ${product.name}`
          }
          aria-pressed={isSaved}
          className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-[#fbfaf7]/90 text-[#41443e] transition-colors hover:bg-white"
        >
          <Heart
            size={17}
            strokeWidth={1.5}
            className={isSaved ? "fill-[#a36e4d] text-[#a36e4d]" : ""}
          />
        </button>
        {hasSizes ? (
          <Link className={actionClassName} href={`/products/${product.id}`}>
            <Plus size={15} />
            Choose size
          </Link>
        ) : (
          <button
            type="button"
            disabled={checking}
            onClick={() => void addToBag()}
            className={actionClassName}
          >
            {added ? <Check size={15} /> : <Plus size={15} />}
            {added ? "Added to bag" : "Add to bag"}
          </button>
        )}
      </div>
      {notice && <p role="status" className="mt-2 text-xs text-red-700">{notice}</p>}
      <div className="flex items-start justify-between gap-2 pt-3.5">
        <div className="min-w-0">
          <Link
            className="text-[13px] font-medium text-[#2e332d] transition-colors hover:text-[#8b6349] sm:text-sm"
            href={`/products/${product.id}`}
          >
            {product.name}
          </Link>
          <p className="mt-1 text-[11px] text-[#818178]">
            {product.color} · {product.category}
          </p>
          <p className="mt-2 flex items-center gap-1 text-[10px] text-[#77776f]">
            <Star size={11} className="fill-[#b3835b] text-[#b3835b]" />
            {product.rating} <span>({product.reviewCount})</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-[12px] text-[#30362f] sm:text-[13px]">
            {formatPrice(product.price)}
          </span>
          {product.compareAtPrice && (
            <span className="text-[10px] text-[#96958c] line-through">
              {formatPrice(product.compareAtPrice)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
