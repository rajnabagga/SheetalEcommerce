"use client";

import Link from "next/link";
import { storefrontProductPath } from "@sheetal/shared";
import React, { useEffect, useRef, useState } from "react";
import type { LiveProduct } from "@/components/storefront/live-product-card";
import { ReviewRating } from "@/components/storefront/review-rating";
import { apiGet } from "@/lib/storefront-api";
import { formatPrice } from "@/lib/products";

export function TrendingProductCard({
  product,
  collection,
}: {
  product: LiveProduct;
  collection: boolean;
}) {
  const image = product.images.find((item) => item.isPrimary) ?? product.images[0];
  const price = Number(product.price);
  const compareAt = Number(product.compareAtPrice ?? 0);
  const discount = compareAt > price ? Math.round((1 - price / compareAt) * 100) : 0;
  const href = storefrontProductPath(product);

  return (
    <li className="w-[70%] shrink-0 snap-start sm:w-[calc((100%-2.5rem)/3)] lg:w-[calc((100%-3.75rem)/4)]">
      <Link href={href} className="group block">
        <div className="aspect-[4/5] overflow-hidden rounded-2xl bg-gradient-to-br from-[#e9dcc0] to-[#c9a35a]">
          {image && (
            // eslint-disable-next-line @next/next/no-img-element -- admin-supplied URLs from arbitrary hosts
            <img
              src={image.url}
              alt={image.altText ?? product.name}
              loading="lazy"
              draggable={false}
              className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
            />
          )}
        </div>
        <h3 className="mt-4 text-center text-base text-[#1f2d3d]">
          {product.name}
        </h3>
      </Link>
      {!collection && (
        <div className="text-center">
          <ReviewRating {...product.reviewSummary} href={`${href}#reviews`} variant="card" />
        </div>
      )}
      <Link href={href} className="group block">
        <p className="mt-2 text-center text-sm text-[#1f2d3d]">
          <span className="font-medium">{formatPrice(price)}</span>
          {discount > 0 && (
            <>
              {" "}
              <span className="text-xs text-[#8a8f98] line-through">
                {formatPrice(compareAt)}
              </span>{" "}
              <span className="text-xs text-[#8a5a14]">{discount}% OFF</span>
            </>
          )}
        </p>
        <span className="home-action mx-auto mt-3 flex">
          View product
        </span>
      </Link>
    </li>
  );
}

export function TrendingSection({ collection = false }: { collection?: boolean }) {
  const [items, setItems] = useState<LiveProduct[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const trackRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadProducts() {
      if (!collection) {
        return apiGet<LiveProduct[]>("/products?trending=true&limit=24");
      }
      const products: LiveProduct[] = [];
      let page = 1;
      let batch: LiveProduct[];
      do {
        batch = await apiGet<LiveProduct[]>(
          `/products?collection=true&limit=100&page=${page++}`,
        );
        products.push(...batch);
      } while (batch.length === 100);
      return products;
    }
    loadProducts()
      .then((data) => {
        if (!cancelled) setItems(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load homepage products:", caught);
        if (!cancelled && collection) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collection]);

  if (items.length === 0 && !error && (!collection || !loading)) return null;

  const headingId = collection ? "collections-heading" : "trending-heading";
  const title = collection ? "Collections" : "Trending This Week";
  const label = collection ? "collection" : "trending";

  function scrollByPage(direction: 1 | -1) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <section
      aria-labelledby={headingId}
      className={
        collection
          ? "bg-[#fafafa] py-14 sm:py-20"
          : "bg-white bg-[url('/trending-background.webp')] bg-[length:100%_100%] bg-center bg-no-repeat py-14 sm:py-20"
      }
    >
      <div className="mx-auto max-w-[1440px] px-5 sm:px-8 lg:px-12">
        <div className="flex items-center justify-center gap-4 sm:gap-8">
          <span aria-hidden="true" className="hidden h-px w-14 bg-[#8a5a14] sm:block" />
          <h2
            id={headingId}
            className="text-center font-[var(--font-heading)] text-3xl text-[#6b430c] sm:text-4xl"
          >
            {title}
          </h2>
          <span aria-hidden="true" className="hidden h-px w-14 bg-[#8a5a14] sm:block" />
        </div>
        <p className="mt-3 text-center text-sm text-[#1f2d3d] sm:text-base">
          Best-Selling Gems: Signature sarees, ensembles, and Indo-Western pieces that
          define Studio By Sheetal.
        </p>

        {error ? (
          <p role="alert" className="mt-8 text-center text-sm text-rose-700">
            Collections could not be loaded. Please try again later.
          </p>
        ) : collection && loading ? (
          <p role="status" className="mt-8 text-center text-sm text-[#1f2d3d]">
            Loading collections…
          </p>
        ) : (
          <div className="relative mt-10 sm:mt-14">
            <button
              type="button"
              aria-label={`Scroll ${label} products left`}
              onClick={() => scrollByPage(-1)}
              className="absolute -left-1 top-1/3 z-10 hidden size-10 items-center justify-center rounded-full bg-white/90 text-2xl text-[#112f23] shadow hover:bg-white sm:flex"
            >
              ←
            </button>
            <ul
              ref={trackRef}
              tabIndex={0}
              aria-label={`${title} products`}
              className="flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] sm:gap-5 [&::-webkit-scrollbar]:hidden"
            >
              {items.map((product) => (
                <TrendingProductCard key={product.id} product={product} collection={collection} />
              ))}
            </ul>
            <button
              type="button"
              aria-label={`Scroll ${label} products right`}
              onClick={() => scrollByPage(1)}
              className="absolute -right-1 top-1/3 z-10 hidden size-10 items-center justify-center rounded-full bg-white/90 text-2xl text-[#112f23] shadow hover:bg-white sm:flex"
            >
              →
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
