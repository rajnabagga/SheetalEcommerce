"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useCartStore } from "@/lib/cart-store";
import {
  checkoutSessionSchema,
  isCustomerCheckoutSession,
  type CheckoutSession,
} from "@/lib/checkout-session";
import { apiGet, StorefrontApiError } from "@/lib/storefront-api";
import { CheckoutForm } from "./checkout-form";
import { CheckoutHeader } from "./checkout-header";

export function CheckoutPage({ nonce }: { nonce?: string }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<"address" | "payment">("address");
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [serverTax, setServerTax] = useState<number | null>(null);
  const [serverShipping, setServerShipping] = useState<number | null>(null);
  const [serverPlatform, setServerPlatform] = useState<number | null>(null);
  const [serverCod, setServerCod] = useState<number | null>(null);
  const [user, setUser] = useState<CheckoutSession | null>(null);
  const [accountError, setAccountError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const items = useCartStore((state) => state.items);

  useEffect(() => {
    void useCartStore.persist.rehydrate().then(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready || !items.length || user) return;
    let active = true;
    void apiGet<unknown>("/auth/me")
      .then((response) => {
        if (!active) return;
        const result = checkoutSessionSchema.safeParse(response);
        if (!result.success) throw new Error("Invalid checkout session response.");
        if (!isCustomerCheckoutSession(result.data)) {
          router.replace("/login?next=checkout&reason=customer");
          return;
        }
        setUser(result.data);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof StorefrontApiError && error.status === 401) {
          router.replace("/login?next=checkout");
        } else {
          console.error("Could not check checkout session:", error);
          setAccountError("We couldn’t check your account. Please try again.");
        }
      });
    return () => {
      active = false;
    };
  }, [ready, items.length, user, router, attempt]);

  return (
    <>
      <CheckoutHeader step={step} />
      <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8 sm:py-14">
        {!ready ? (
          <div
            role="status"
            aria-label="Loading checkout"
            className="h-64 animate-pulse bg-[#f0eee8]"
          />
        ) : items.length === 0 && serverTotal === null ? (
          <div className="py-16 text-center">
            <h1 className="font-[var(--font-heading)] text-3xl text-[#765522]">
              Your bag is empty.
            </h1>
            <p className="mt-2 text-sm text-[#77776f]">
              Add a few good things before heading to checkout.
            </p>
            <Link
              className="mt-6 inline-flex min-h-12 items-center justify-center bg-[#715622] px-6 text-xs font-semibold uppercase tracking-wide text-white hover:bg-[#584217]"
              href="/products"
            >
              Back to the collection
            </Link>
          </div>
        ) : accountError ? (
          <div role="alert" className="py-12 text-center text-sm text-red-800">
            <p>{accountError}</p>
            <button
              type="button"
              className="mt-4 underline"
              onClick={() => {
                setAccountError("");
                setAttempt((current) => current + 1);
              }}
            >
              Try again
            </button>
          </div>
        ) : !user ? (
          <p role="status" className="py-12 text-center text-sm text-[#77776f]">
            Checking your account…
          </p>
        ) : (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(300px,420px)] lg:gap-16">
            <CheckoutForm
              nonce={nonce}
              user={user}
              step={step}
              onStepChange={setStep}
              serverTotals={{ total: serverTotal, tax: serverTax, shipping: serverShipping, platform: serverPlatform, cod: serverCod }}
              onOrderCreated={(amount, tax, shipping, platform, cod) => {
                setServerTotal(amount);
                setServerTax(tax);
                setServerShipping(shipping);
                setServerPlatform(platform);
                setServerCod(cod);
              }}
            />
          </div>
        )}
      </div>
    </>
  );
}
