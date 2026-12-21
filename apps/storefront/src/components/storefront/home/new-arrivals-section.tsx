"use client";

import Link from "next/link";
import { storefrontProductPath } from "@sheetal/shared";
import React, { useEffect, useState } from "react";
import type { LiveProduct } from "@/components/storefront/live-product-card";
import { ReviewRating } from "@/components/storefront/review-rating";
import { apiGet } from "@/lib/storefront-api";
import { formatPrice } from "@/lib/products";

export function NewArrivalProductCard({ product }: { product: LiveProduct }) {
  const image = product.images.find((item) => item.isPrimary) ?? product.images[0];
  const price = Number(product.price);
  const compareAt = Number(product.compareAtPrice ?? 0);
  const discount = compareAt > price ? Math.round((1 - price / compareAt) * 100) : 0;
  const href = storefrontProductPath(product);

  return (
    <li className="w-[70%] shrink-0 snap-start sm:w-[calc((100%-2.5rem)/3)]">
      <Link href={href} className="group block">
        <div className="aspect-[3/4] overflow-hidden rounded-2xl bg-gradient-to-br from-[#e9dcc0] to-[#c9a35a]">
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
        <h3 className="mt-4 text-center text-sm text-[#1f2d3d]">
          {product.name}
        </h3>
      </Link>
      <div className="text-center">
        <ReviewRating {...product.reviewSummary} href={`${href}#reviews`} variant="card" />
      </div>
      <Link href={href} className="group block">
        <p className="mt-2 text-center text-sm text-[#1f2d3d]">
          <span className="font-medium">{formatPrice(price)}</span>
          {discount > 0 && (
            <>
              {" "}
              <span className="text-xs text-[#8a8f98] line-through">
                {formatPrice(compareAt)}
              </span>{" "}
              <span className="text-xs font-semibold text-[#8a5a14]">
                {discount}% OFF
              </span>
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

export function NewArrivalsSection() {
  const [items, setItems] = useState<LiveProduct[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiGet<LiveProduct[]>("/products?newArrival=true&sort=newest&limit=24")
      .then((data) => {
        if (!cancelled) setItems(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="new-arrivals-heading"
      className="bg-white py-14 sm:py-20"
    >
      <div className="mx-auto grid max-w-[1440px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:px-12">
        <div className="text-center lg:text-left">
          <h2
            id="new-arrivals-heading"
            className="font-[var(--font-heading)] text-4xl text-[#6b430c]"
          >
            New Arrivals
          </h2>
          <p className="mx-auto mt-5 max-w-sm text-lg leading-8 text-[#1f2d3d] lg:mx-0">
            Explore our latest collection of exquisite designs crafted with love.
          </p>
          <Link
            href="/products?sort=new"
            className="home-action mt-8"
          >
            View all
          </Link>
        </div>

        <ul className="flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] sm:gap-5 [&::-webkit-scrollbar]:hidden">
          {items.map((product) => (
            <NewArrivalProductCard key={product.id} product={product} />
          ))}
        </ul>
      </div>
    </section>
  );
}
