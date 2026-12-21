"use client";

import Link from "next/link";
import { ArrowLeft, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getCartItemKey, useCartStore, type CartItem } from "@/lib/cart-store";
import { formatPrice } from "@/lib/products";
import { canAddVariant, checkVariantStock, stockCheckErrorMessage, stockLimitMessage } from "@/lib/variant-stock";
import { useWishlistStore } from "@/lib/wishlist-store";
import { CheckoutSummary } from "./checkout-summary";

export function CartPage() {
  const [ready, setReady] = useState(false);
  const [stockMessages, setStockMessages] = useState<Record<string, string>>({});
  const [checking, setChecking] = useState<Record<string, boolean>>({});
  const checkingRef = useRef(new Set<string>());
  const items = useCartStore((state) => state.items);
  const removeItem = useCartStore((state) => state.removeItem);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const itemCount = items.reduce((total, item) => total + item.quantity, 0);

  useEffect(() => {
    void useCartStore.persist.rehydrate().then(() => setReady(true));
  }, []);

  async function increaseQuantity(item: CartItem) {
    const key = getCartItemKey(item);
    if (checkingRef.current.has(key)) return;
    checkingRef.current.add(key);
    setChecking((current) => ({ ...current, [key]: true }));
    setStockMessages((current) => ({ ...current, [key]: "" }));
    try {
      const result = await checkVariantStock(item.product.id, item.variantId, item.variantLabel);
      if (!canAddVariant(item.product.id, result, 1)) {
        setStockMessages((current) => ({ ...current, [key]: stockLimitMessage(result.limit) }));
        return;
      }
      const currentItem = useCartStore.getState().items.find((entry) => getCartItemKey(entry) === key);
      if (currentItem) setQuantity(key, currentItem.quantity + 1);
    } catch (error) {
      console.error("Could not check variant stock:", error);
      setStockMessages((current) => ({ ...current, [key]: stockCheckErrorMessage(error) }));
    } finally {
      checkingRef.current.delete(key);
      setChecking((current) => ({ ...current, [key]: false }));
    }
  }

  if (!ready) {
    return (
      <div role="status" aria-label="Loading your bag" className="space-y-4">
        <div className="h-28 animate-pulse bg-[#f0eee8]" />
        <div className="h-28 animate-pulse bg-[#f0eee8]" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex min-h-[360px] flex-col items-center justify-center px-6 text-center">
        <ShoppingBag size={30} className="text-[#8b7341]" aria-hidden="true" />
        <h1 className="mt-5 font-[var(--font-heading)] text-3xl text-[#765522]">
          Your bag is empty.
        </h1>
        <p className="mt-2 text-sm text-[#77776f]">Find something you love.</p>
        <Link
          className="mt-6 inline-flex min-h-12 items-center bg-[#715622] px-6 text-xs font-semibold uppercase tracking-wide text-white hover:bg-[#584217]"
          href="/products"
        >
          Explore the collection
        </Link>
      </div>
    );
  }

  return (
    <>
      <h1 className="font-[var(--font-heading)] text-4xl text-[#765522] sm:text-5xl">
        My Cart{" "}
        <span className="font-sans text-sm font-normal text-[#343a3b] sm:text-base">
          ({itemCount} {itemCount === 1 ? "item" : "items"})
        </span>
      </h1>
      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(300px,420px)] lg:gap-16">
        <div>
          <ul className="divide-y divide-[#ebe8e2]">
            {items.map((item) => {
              const itemKey = getCartItemKey(item);
              const regularPrice = item.product.compareAtPrice;
              const hasDiscount =
                regularPrice != null && regularPrice > item.product.price;
              return (
                <li className="flex gap-4 py-5 first:pt-0 sm:gap-5" key={itemKey}>
                  <Link
                    className="h-32 w-24 shrink-0 overflow-hidden bg-[#eeeae2] sm:h-40 sm:w-28"
                    href={`/products/${encodeURIComponent(item.product.id)}`}
                    aria-label={`View ${item.product.name}`}
                  >
                    {item.product.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.product.image}
                        alt={item.product.imageAlt || item.product.name}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </Link>
                  <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:justify-between">
                    <div className="min-w-0">
                      <Link
                        className="text-sm font-medium tracking-wide text-[#303338] hover:text-[#80602a] sm:text-base"
                        href={`/products/${encodeURIComponent(item.product.id)}`}
                      >
                        {item.product.name}
                      </Link>
                      {(item.product.color || item.variantLabel) && (
                        <p className="mt-1 text-xs text-[#737e89]">
                          {[item.product.color, item.variantLabel]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      <button
                        type="button"
                        className="mt-3 text-xs text-[#9b7635] underline underline-offset-4"
                        onClick={() => {
                          const wishlist = useWishlistStore.getState();
                          if (!wishlist.productIds.includes(item.product.id))
                            wishlist.toggle(item.product.id);
                          removeItem(itemKey);
                        }}
                      >
                        Move to wishlist
                      </button>
                    </div>
                    <div className="flex flex-wrap items-start gap-x-4 gap-y-2 sm:justify-end">
                      <div>
                        <p className="text-sm font-semibold text-[#242a2c]">
                          {formatPrice(item.product.price * item.quantity)}
                          {hasDiscount && (
                            <>
                              {" "}
                              <span className="font-normal text-[#86909b] line-through">
                                {formatPrice(regularPrice * item.quantity)}
                              </span>{" "}
                              <span className="text-[#8a6227]">
                                [
                                {Math.round(
                                  (1 - item.product.price / regularPrice) * 100,
                                )}
                                % off]
                              </span>
                            </>
                          )}
                        </p>
                        <div className="mt-2 flex items-center">
                          <button
                            className="flex size-8 items-center justify-center hover:bg-[#efede8]"
                            type="button"
                            aria-label={`Decrease ${item.product.name} quantity`}
                            onClick={() => { setStockMessages((current) => ({ ...current, [itemKey]: "" })); setQuantity(itemKey, item.quantity - 1); }}
                          >
                            <Minus size={13} />
                          </button>
                          <span className="min-w-7 text-center text-sm">
                            {item.quantity}
                          </span>
                          <button
                            className="flex size-8 items-center justify-center hover:bg-[#efede8]"
                            type="button"
                            aria-label={`Increase ${item.product.name} quantity`}
                            disabled={checking[itemKey]}
                            onClick={() => void increaseQuantity(item)}
                          >
                            <Plus size={13} />
                          </button>
                        </div>
                        {stockMessages[itemKey] && <p role="status" className="mt-2 max-w-64 text-xs text-[#a34c43]">{stockMessages[itemKey]}</p>}
                      </div>
                      <button
                        className="flex size-8 items-center justify-center text-[#343a3b] hover:text-[#a34c43]"
                        type="button"
                        aria-label={`Remove ${item.product.name} from bag`}
                        onClick={() => removeItem(itemKey)}
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <Link
            className="mt-6 inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-[#765522] hover:underline"
            href="/products"
          >
            <ArrowLeft size={15} /> Continue shopping
          </Link>
        </div>
        <CheckoutSummary items={items} showCoupons>
          <Link
            className="mt-7 flex min-h-14 items-center justify-center rounded bg-[#715622] px-5 text-sm font-semibold uppercase tracking-wide text-white hover:bg-[#584217]"
            href="/checkout"
          >
            Proceed to buy
          </Link>
        </CheckoutSummary>
      </div>
    </>
  );
}
