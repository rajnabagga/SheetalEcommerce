"use client";

import { Check, Heart, Minus, Plus, ShoppingBag, Truck } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCartConfirmationStore, useCartStore } from "@/lib/cart-store";
import { formatPrice, type Product } from "@/lib/products";
import { useWishlistStore } from "@/lib/wishlist-store";
import { canAddVariant, checkVariantStock, stockCheckErrorMessage, stockLimitMessage } from "@/lib/variant-stock";

export function ProductPurchasePanel({ product }: { product: Product }) {
  const [size, setSize] = useState("M");
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const addItem = useCartStore((state) => state.addItem);
  const isSaved = useWishlistStore((state) => state.productIds.includes(product.id));
  const toggleSaved = useWishlistStore((state) => state.toggle);
  const hasSizes = product.category === "Clothing";

  const addToBag = async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    setNotice("");
    try {
      const stock = await checkVariantStock(product.id, undefined, hasSizes ? size : undefined);
      if (!canAddVariant(product.id, stock, quantity)) {
        setNotice(stockLimitMessage(stock.limit));
        return;
      }
      addItem(product, hasSizes ? size : undefined, stock.variantId, quantity);
      useCartConfirmationStore.getState().show(product.name);
      setAdded(true);
      window.setTimeout(() => setAdded(false), 1500);
    } catch (error) {
      console.error("Could not check variant stock:", error);
      setNotice(stockCheckErrorMessage(error));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };

  return (
    <div className="mt-7">
      <div className="flex flex-wrap items-baseline gap-3">
        <p className="text-lg font-medium text-[#2e332d]">
          {formatPrice(product.price)}
        </p>
        {product.compareAtPrice && (
          <p className="text-sm text-[#96958c] line-through">
            {formatPrice(product.compareAtPrice)}
          </p>
        )}
        {product.compareAtPrice && (
          <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-[#8b6349]">
            A little less
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-[#818178]">
        Taxes included. Shipping calculated at checkout.
      </p>

      {hasSizes && (
        <fieldset className="mt-7">
          <legend className="mb-3 text-[10px] font-medium uppercase tracking-[0.14em] text-[#55574f]">
            Size <span className="ml-1 text-[#8a8a82]">{size}</span>
          </legend>
          <div className="flex gap-2">
            {["XS", "S", "M", "L", "XL"].map((option) => (
              <button
                className={`flex size-11 items-center justify-center border text-xs transition-colors ${
                  size === option
                    ? "border-[#35483a] bg-[#35483a] text-white"
                    : "border-[#ddd9d0] text-[#55574f] hover:border-[#35483a]"
                }`}
                key={option}
                type="button"
                disabled={checking}
                aria-pressed={size === option}
                onClick={() => setSize(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-7 flex flex-wrap gap-3">
        <div className="flex h-12 items-center border border-[#dedbd2]">
          <button
            className="flex size-11 items-center justify-center text-[#55574f] hover:bg-[#f1efe9]"
            type="button"
            aria-label="Decrease quantity"
            disabled={checking}
            onClick={() => setQuantity((current) => Math.max(1, current - 1))}
          >
            <Minus size={14} />
          </button>
          <span className="w-7 text-center text-sm" aria-live="polite">
            {quantity}
          </span>
          <button
            className="flex size-11 items-center justify-center text-[#55574f] hover:bg-[#f1efe9]"
            type="button"
            aria-label="Increase quantity"
            disabled={checking}
            onClick={() => setQuantity((current) => Math.min(10, current + 1))}
          >
            <Plus size={14} />
          </button>
        </div>
        <Button
          className="h-12 flex-1 rounded-none bg-[#35483a] px-5 text-[10px] font-medium uppercase tracking-[0.14em] text-white hover:bg-[#26372a]"
          type="button"
          disabled={checking}
          onClick={() => void addToBag()}
        >
          {added ? <Check size={16} /> : <ShoppingBag size={16} />}
          {added ? "Added to your bag" : "Add to bag"}
        </Button>
        <button
          className={`flex size-12 items-center justify-center border border-[#dedbd2] transition-colors hover:border-[#a36e4d] ${
            isSaved ? "text-[#a36e4d]" : "text-[#55574f]"
          }`}
          type="button"
          aria-label={isSaved ? "Remove from wishlist" : "Add to wishlist"}
          aria-pressed={isSaved}
          onClick={() => toggleSaved(product.id)}
        >
          <Heart
            size={18}
            className={isSaved ? "fill-[#a36e4d]" : ""}
            strokeWidth={1.5}
          />
        </button>
      </div>
      {notice && <p role="status" className="mt-2 text-sm text-red-700">{notice}</p>}
      <div className="mt-6 flex items-center gap-3 border-y border-[#e9e6de] py-4 text-xs text-[#66675f]">
        <Truck size={16} className="text-[#71806b]" />
        Free shipping over ₹2,500 · Easy 7-day returns
      </div>
    </div>
  );
}
