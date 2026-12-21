"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Product } from "@/lib/products";

export type CartItem = {
  product: Product;
  quantity: number;
  variantLabel?: string;
  variantId?: string;
};

type CartState = {
  items: CartItem[];
  revision: string | null;
  sessionId: string | null;
  ensureRevision: () => void;
  startNewSession: (previousSessionId: string) => void;
  addItem: (
    product: Product,
    variantLabel?: string,
    variantId?: string,
    quantity?: number,
  ) => void;
  removeItem: (itemKey: string) => void;
  setQuantity: (itemKey: string, quantity: number) => void;
  clearCart: () => void;
};

export const getCartItemKey = (item: CartItem) =>
  item.variantId
    ? `${item.product.id}:variant:${item.variantId}`
    : item.variantLabel
      ? `${item.product.id}:${item.variantLabel}`
      : item.product.id;

export const useCartConfirmationStore = create<{
  productName: string | null;
  show: (productName: string) => void;
  dismiss: () => void;
}>((set) => ({
  productName: null,
  show: (productName) => set({ productName }),
  dismiss: () => set({ productName: null }),
}));

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      revision: null,
      sessionId: null,
      ensureRevision: () =>
        set((state) => state.revision && state.sessionId ? state : {
          revision: state.revision ?? crypto.randomUUID(),
          sessionId: state.sessionId ?? crypto.randomUUID(),
        }),
      startNewSession: (previousSessionId) =>
        set((state) => state.sessionId === previousSessionId
          ? { sessionId: crypto.randomUUID(), revision: crypto.randomUUID() }
          : state),
      addItem: (product, variantLabel, variantId, quantity = 1) =>
        set((state) => {
          const newItem = { product, variantLabel, variantId, quantity };
          const existingItem = state.items.find(
            (item) => getCartItemKey(item) === getCartItemKey(newItem),
          );

          if (existingItem) {
            return {
              revision: crypto.randomUUID(),
              items: state.items.map((item) =>
                getCartItemKey(item) === getCartItemKey(newItem)
                  ? {
                      ...item,
                      product,
                      variantLabel,
                      quantity: item.quantity + quantity,
                    }
                  : item,
              ),
            };
          }

          return {
            revision: crypto.randomUUID(),
            items: [...state.items, newItem],
          };
        }),
      removeItem: (itemKey) =>
        set((state) =>
          state.items.some((item) => getCartItemKey(item) === itemKey)
            ? {
                revision: crypto.randomUUID(),
                items: state.items.filter((item) => getCartItemKey(item) !== itemKey),
              }
            : state,
        ),
      setQuantity: (itemKey, quantity) =>
        set((state) => {
          const item = state.items.find((entry) => getCartItemKey(entry) === itemKey);
          if (!item || item.quantity === quantity) return state;
          return {
            revision: crypto.randomUUID(),
            items:
              quantity <= 0
                ? state.items.filter((entry) => getCartItemKey(entry) !== itemKey)
                : state.items.map((entry) =>
                    getCartItemKey(entry) === itemKey ? { ...entry, quantity } : entry,
                  ),
          };
        }),
      clearCart: () =>
        set((state) => state.items.length ? {
          items: [], revision: crypto.randomUUID(), sessionId: crypto.randomUUID(),
        } : state),
    }),
    {
      name: "sheetal-cart",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
    },
  ),
);
