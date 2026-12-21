"use client";

import { useEffect, useState } from "react";
import {
  readRecentlyViewed,
  RECENTLY_VIEWED_KEY,
  RECENTLY_VIEWED_LIMIT,
  updateRecentlyViewed,
} from "@/lib/recently-viewed";
import { apiGet } from "@/lib/storefront-api";
import { RelatedProductCard, type RelatedProduct } from "./related-product-card";

type ViewState = {
  products: RelatedProduct[];
  loading: boolean;
  message: string;
};

export function RecentlyViewedProducts({ productId }: { productId: string }) {
  const [state, setState] = useState<ViewState>({ products: [], loading: true, message: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!active) return;
      let history: string[] = [];
      let message = "";
      try {
        history = readRecentlyViewed(window.localStorage.getItem(RECENTLY_VIEWED_KEY));
      } catch (error) {
        console.error("Could not read recently viewed products:", error);
        message = "Your recently viewed history could not be read.";
      }

      try {
        window.localStorage.setItem(
          RECENTLY_VIEWED_KEY,
          JSON.stringify(updateRecentlyViewed(history, productId)),
        );
      } catch (error) {
        console.error("Could not save recently viewed products:", error);
        message = "Your recently viewed history could not be saved in this browser.";
      }

      const previous = history.filter((id) => id !== productId).slice(0, RECENTLY_VIEWED_LIMIT);
      if (!previous.length) {
        if (active) setState({ products: [], loading: false, message });
        return;
      }

      try {
        const params = new URLSearchParams({ limit: String(RECENTLY_VIEWED_LIMIT) });
        previous.forEach((id) => params.append("ids", id));
        const products = await apiGet<RelatedProduct[]>(`/products?${params}`);
        const byId = new Map(products.map((product) => [product.id, product]));
        if (active) {
          setState({
            products: previous.flatMap((id) => {
              const product = byId.get(id);
              return product ? [product] : [];
            }).slice(0, 4),
            loading: false,
            message,
          });
        }
      } catch (error) {
        console.error("Could not load recently viewed products:", error);
        if (active) {
          setState({
            products: [],
            loading: false,
            message: "Recently viewed products could not be loaded. Please try again.",
          });
        }
      }
    }

    void Promise.resolve().then(load);
    return () => {
      active = false;
    };
  }, [productId, attempt]);

  if (!state.loading && !state.products.length && !state.message) return null;

  return (
    <section className="border-t border-[#e9e6de] py-10" aria-labelledby="recently-viewed-title">
      <h2 id="recently-viewed-title" className="font-[var(--font-heading)] text-2xl text-[#8b6349]">
        Recently viewed products
      </h2>
      {state.loading && <p role="status" className="mt-5 text-sm">Loading recently viewed products...</p>}
      {state.message && (
        <p role="alert" className="mt-5 text-sm text-red-700">
          {state.message}{" "}
          <button type="button" className="underline" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </p>
      )}
      {state.products.length > 0 && (
        <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {state.products.map((item) => (
            <li key={item.id}><RelatedProductCard item={item} /></li>
          ))}
        </ul>
      )}
    </section>
  );
}
