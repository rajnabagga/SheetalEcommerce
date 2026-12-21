"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/storefront-api";
import { categoryHref } from "@/lib/category-navigation";

type CategoryCard = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
};

type ApiCategory = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  parentId: string | null;
};

export function CategoryCarousel() {
  const [items, setItems] = useState<CategoryCard[] | null>(null);
  const [error, setError] = useState(false);
  const trackRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<ApiCategory[]>("/categories")
      .then((data) => {
        if (!cancelled) {
          setItems(
            data.map((category) => ({
              id: category.id,
              name: category.name,
              slug: category.slug,
              imageUrl: category.imageUrl,
            })),
          );
        }
      })
      .catch((caught: unknown) => {
        console.error("Could not load categories:", caught);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function scrollByPage(direction: 1 | -1) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <section
      aria-labelledby="category-carousel-heading"
      className="bg-white py-14 sm:py-20"
    >
      <div className="mx-auto max-w-[1440px] px-5 sm:px-8 lg:px-12">
        <div className="flex items-center justify-center gap-4 sm:gap-8">
          <span aria-hidden="true" className="hidden h-px w-14 bg-[#8a5a14] sm:block" />
          <h2
            id="category-carousel-heading"
            className="text-center font-[var(--font-heading)] text-3xl text-[#6b430c] sm:text-5xl"
          >
            Bring Out The Hidden Beauty
          </h2>
          <span aria-hidden="true" className="hidden h-px w-14 bg-[#8a5a14] sm:block" />
        </div>
        <p className="mt-3 text-center text-sm text-[#1f2d3d] sm:text-base">
          Designer pieces that blend traditional charm with modern silhouettes for every
          occasion.
        </p>

        {error ? (
          <p role="alert" className="mt-8 text-center text-sm text-rose-700">Categories could not be loaded.</p>
        ) : !items ? (
          <p role="status" className="mt-8 text-center text-sm">Loading categories…</p>
        ) : items.length === 0 ? (
          <p className="mt-8 text-center text-sm">No categories are available yet.</p>
        ) : <div className="relative mt-10 sm:mt-14">
          <button
            type="button"
            aria-label="Scroll categories left"
            onClick={() => scrollByPage(-1)}
            className="absolute -left-1 top-1/2 z-10 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-2xl text-[#112f23] shadow hover:bg-white sm:flex"
          >
            ←
          </button>
          <ul
            ref={trackRef}
            className="flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] sm:gap-5 [&::-webkit-scrollbar]:hidden"
          >
            {items.map((category) => (
              <li
                key={category.id}
                className="w-[70%] shrink-0 snap-start sm:w-[calc((100%-2.5rem)/3)] lg:w-[calc((100%-6rem)/5)]"
              >
                <Link
                  href={categoryHref(category.slug)}
                  className="group relative block aspect-[4/5] overflow-hidden rounded-2xl bg-gradient-to-br from-[#e9dcc0] to-[#c9a35a]"
                >
                  {category.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- admin-supplied URLs from arbitrary hosts
                    <img
                      src={category.imageUrl}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/60 to-transparent" />
                  <span className="absolute inset-x-0 bottom-4 text-center font-[var(--font-heading)] text-2xl text-white group-hover:text-[#f7c343]">
                    {category.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <button
            type="button"
            aria-label="Scroll categories right"
            onClick={() => scrollByPage(1)}
            className="absolute -right-1 top-1/2 z-10 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-2xl text-[#112f23] shadow hover:bg-white sm:flex"
          >
            →
          </button>
        </div>}
      </div>
    </section>
  );
}
