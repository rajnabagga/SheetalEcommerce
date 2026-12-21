"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useCartStore } from "@/lib/cart-store";
import { checkoutSessionSchema, isCustomerCheckoutSession } from "@/lib/checkout-session";
import { apiGet, apiPost, StorefrontApiError } from "@/lib/storefront-api";
import { useWishlistStore } from "@/lib/wishlist-store";

export function CartHydrator() {
  const pathname = usePathname();
  const scheduleRef = useRef<() => void>(() => {});
  useEffect(() => {
    let active = true;
    let ready = false;
    let running = false;
    let pending = false;
    let timer: number | undefined;

    function schedule() {
      if (!active || !ready) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void sync(), 600);
    }

    async function sync() {
      if (!active) return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      try {
        const session = checkoutSessionSchema.parse(await apiGet<unknown>("/auth/me"));
        if (!isCustomerCheckoutSession(session)) return;
        const { items, revision, sessionId } = useCartStore.getState();
        if (!revision || !sessionId) return;
        const missingVariant = items.some((item) => !item.variantId);
        if (missingVariant) console.error("Could not track an abandoned cart: an item has no variant.");
        await apiPost("/cart/abandonment", {
          expectedUserId: session.id,
          revision,
          sessionId,
          items: missingVariant
            ? []
            : items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
        });
      } catch (error) {
        if (!(error instanceof StorefrontApiError && error.status === 401)) {
          console.error("Could not synchronize cart reminders:", error);
        }
      } finally {
        running = false;
        if (pending) {
          pending = false;
          schedule();
        }
      }
    }

    scheduleRef.current = schedule;
    const unsubscribe = useCartStore.subscribe((state, previous) => {
      if (state.revision !== previous.revision) schedule();
    });
    void useCartStore.persist.rehydrate()
      .then(() => {
        if (!active) return;
        useCartStore.getState().ensureRevision();
        ready = true;
        schedule();
      })
      .catch((error: unknown) => console.error("Could not load cart reminders:", error));
    void useWishlistStore.persist.rehydrate();
    window.addEventListener("focus", schedule);
    window.addEventListener("online", schedule);
    return () => {
      active = false;
      window.clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("focus", schedule);
      window.removeEventListener("online", schedule);
      scheduleRef.current = () => {};
    };
  }, []);
  useEffect(() => {
    scheduleRef.current();
  }, [pathname]);

  return null;
}
