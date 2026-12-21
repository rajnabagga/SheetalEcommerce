"use client";

import { Tag, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCouponStore, type AppliedCoupon } from "@/lib/coupon-store";
import type { CartItem } from "@/lib/cart-store";
import { formatPrice } from "@/lib/products";
import { apiPost } from "@/lib/storefront-api";

type ValidateResponse = {
  code: string;
  name: string | null;
  type: AppliedCoupon["type"];
  amount: string | number;
};

type AvailableCoupon = {
  code: string;
  name: string | null;
  description: string | null;
  type: AppliedCoupon["type"];
  value: string;
  requirements: string[];
  eligible: boolean;
  amount: string | null;
  hint: string | null;
};

function cartPayload(items: CartItem[]) {
  return items.map((item) => ({
    productId: item.product.id,
    variantId: item.variantId,
    quantity: item.quantity,
  }));
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Could not apply this coupon.";
}

function offerBadge(coupon: AvailableCoupon) {
  if (coupon.type === "BUY_ONE_GET_ONE") return "Buy 1 Get 1";
  return coupon.type === "PERCENTAGE"
    ? `${Number(coupon.value)}% OFF`
    : `₹${Number(coupon.value)} OFF`;
}

function offerTitle(coupon: AvailableCoupon) {
  if (coupon.type === "BUY_ONE_GET_ONE") return "Buy 1 Get 1 FREE";
  return coupon.type === "PERCENTAGE"
    ? `Get ${Number(coupon.value)}% off`
    : `Get ₹${Number(coupon.value)} off`;
}

function CouponDialog({ items, onClose }: { items: CartItem[]; onClose: () => void }) {
  const setCoupon = useCouponStore((state) => state.setCoupon);
  const applied = useCouponStore((state) => state.coupon);
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offers, setOffers] = useState<AvailableCoupon[] | null>(null);
  const [offersError, setOffersError] = useState(false);
  const [selected, setSelected] = useState<string | null>(applied?.code ?? null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const signature = JSON.stringify(cartPayload(items));

  useEffect(() => {
    let active = true;
    apiPost<AvailableCoupon[]>("/coupons/available", {
      items: JSON.parse(signature) as unknown,
    })
      .then((list) => active && setOffers(list))
      .catch(() => active && setOffersError(true));
    return () => {
      active = false;
    };
  }, [signature]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  async function check(event: React.FormEvent) {
    event.preventDefault();
    if (!code.trim()) return;
    setChecking(true);
    setError(null);
    try {
      const result = await apiPost<ValidateResponse>("/coupons/validate", {
        code: code.trim(),
        items: JSON.parse(signature) as unknown,
      });
      setCoupon({ ...result, amount: Number(result.amount) });
      onClose();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setChecking(false);
    }
  }

  const chosen = offers?.find((offer) => offer.code === selected && offer.eligible);

  function applyChosen() {
    if (!chosen) return;
    setCoupon({
      code: chosen.code,
      name: chosen.name,
      type: chosen.type,
      amount: Number(chosen.amount),
    });
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="apply-coupon-title"
        tabIndex={-1}
        className="flex max-h-[90vh] w-full max-w-[600px] flex-col bg-white outline-none"
      >
        <div className="flex items-center justify-between border-b border-[#e7e1d6] px-7 py-5">
          <h2 id="apply-coupon-title" className="text-3xl font-semibold text-black">
            Apply Coupon
          </h2>
          <button type="button" aria-label="Close" onClick={onClose}>
            <X size={26} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6">
          <form
            onSubmit={(event) => void check(event)}
            className="flex border border-[#c3cfd9] bg-white"
          >
            <input
              aria-label="Coupon code"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.toUpperCase());
                setError(null);
              }}
              placeholder="Enter coupon code"
              maxLength={80}
              className="min-w-0 flex-1 px-5 py-4 text-base uppercase outline-none placeholder:normal-case"
            />
            <button
              type="submit"
              disabled={checking || !code.trim()}
              className="px-6 text-base font-medium disabled:opacity-40"
            >
              {checking ? "Checking…" : "Check"}
            </button>
          </form>
          {error ? (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {error}
            </p>
          ) : (
            <p className="mt-3 text-sm text-[#77776f]">
              Enter a code, or choose one of the offers below.
            </p>
          )}

          <div className="mt-6 space-y-4">
            {offers === null && !offersError && (
              <p className="text-sm text-[#77776f]">Loading offers…</p>
            )}
            {offersError && (
              <p role="alert" className="text-sm text-red-700">
                Could not load offers. You can still enter a code above.
              </p>
            )}
            {offers?.length === 0 && (
              <p className="text-sm text-[#77776f]">
                No offers are available right now.
              </p>
            )}
            {offers?.map((offer) => {
              const isSelected = selected === offer.code;
              return (
                <button
                  key={offer.code}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={!offer.eligible}
                  onClick={() => setSelected(offer.code)}
                  className={`block w-full rounded border border-dashed p-4 text-left transition ${
                    isSelected
                      ? "border-[#715622] bg-[#fffcf5] ring-1 ring-[#715622]"
                      : "border-[#6b7280]"
                  } ${offer.eligible ? "" : "cursor-not-allowed opacity-75"}`}
                >
                  <span className="block border border-dashed border-[#6b7280] px-3 py-2 text-xl font-bold tracking-wide text-[#715622]">
                    {offer.code}
                  </span>
                  <span className="mt-3 inline-block rounded-sm bg-[#d9fbe4] px-2 py-0.5 text-sm text-[#0a6b32]">
                    {offerBadge(offer)}
                  </span>
                  <span className="mt-3 block text-base font-semibold text-[#1f2933]">
                    {offerTitle(offer)}
                  </span>
                  {(offer.description || offer.name) && (
                    <span className="mt-1 block text-sm text-[#667085]">
                      {offer.description || offer.name}
                    </span>
                  )}
                  {offer.requirements.map((line) => (
                    <span key={line} className="mt-1 block text-sm text-[#667085]">
                      {line}
                    </span>
                  ))}
                  {offer.eligible && offer.amount && (
                    <span className="mt-2 block text-sm font-semibold text-[#208c55]">
                      You save {formatPrice(Number(offer.amount))}
                    </span>
                  )}
                  {!offer.eligible && offer.hint && (
                    <span className="mt-2 block text-sm font-medium text-[#d97706]">
                      ({offer.hint})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          disabled={!chosen}
          onClick={applyChosen}
          className="bg-[#715622] py-5 text-base font-bold uppercase tracking-wide text-white disabled:bg-[#9aa1ad]"
        >
          Apply coupon
        </button>
      </div>
    </div>
  );
}

export function CouponBox({ items }: { items: CartItem[] }) {
  const coupon = useCouponStore((state) => state.coupon);
  const setCoupon = useCouponStore((state) => state.setCoupon);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const signature = JSON.stringify(cartPayload(items));
  const appliedCode = coupon?.code;

  // Keep the saving in sync when the bag changes.
  useEffect(() => {
    if (!appliedCode) return;
    let active = true;
    apiPost<ValidateResponse>("/coupons/validate", {
      code: appliedCode,
      items: JSON.parse(signature) as unknown,
    })
      .then((result) => {
        if (active) setCoupon({ ...result, amount: Number(result.amount) });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setCoupon(null);
        setMessage(`Coupon ${appliedCode} was removed: ${messageOf(error)}`);
      });
    return () => {
      active = false;
    };
  }, [appliedCode, signature, setCoupon]);

  return (
    <div className="mb-7">
      <h2 className="text-sm font-bold uppercase tracking-wide text-[#292b29]">
        Coupons
      </h2>
      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-4">
          <Tag size={20} className="shrink-0" />
          {coupon ? (
            <div className="min-w-0">
              <p className="truncate font-semibold text-[#765522]">
                {coupon.code} applied
              </p>
              <p className="text-xs text-[#208c55]">
                You save {formatPrice(coupon.amount)}
              </p>
            </div>
          ) : (
            <span className="text-base text-[#3b3b36]">Apply Coupons</span>
          )}
        </div>
        {coupon ? (
          <div className="flex shrink-0 gap-3 text-xs font-semibold uppercase tracking-wide text-[#765522]">
            <button type="button" className="underline" onClick={() => setOpen(true)}>
              Change
            </button>
            <button
              type="button"
              className="underline"
              onClick={() => {
                setCoupon(null);
                setMessage(null);
              }}
            >
              Remove
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMessage(null);
              setOpen(true);
            }}
            disabled={!items.length}
            className="shrink-0 rounded border border-[#715622] px-4 py-1.5 text-sm font-semibold uppercase tracking-wide text-[#715622] hover:bg-[#fffcf5] disabled:opacity-50"
          >
            Apply
          </button>
        )}
      </div>
      {message && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {message}
        </p>
      )}
      {open && <CouponDialog items={items} onClose={() => setOpen(false)} />}
    </div>
  );
}
