"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageIntro } from "@/components/storefront/page-intro";
import { categoryHref } from "@/lib/category-navigation";
import { apiGet } from "@/lib/storefront-api";

type Category = {
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  description: string | null;
};

export default function CategoriesPage() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    apiGet<Category[]>("/categories")
      .then((data) => {
        if (active) setCategories(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load categories:", caught);
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-[1320px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="Take a look around"
        title="Find your kind of everyday."
        description="Browse by the things you love, made with a little more thought."
      />
      {error ? (
        <p role="alert" className="mt-9 text-rose-700">
          Categories could not be loaded.
        </p>
      ) : !categories ? (
        <p role="status" className="mt-9">
          Loading categories…
        </p>
      ) : categories.length === 0 ? (
        <p className="mt-9">No categories are available yet.</p>
      ) : (
        <div className="mt-9 grid gap-5 sm:grid-cols-3">
          {categories.map((category) => (
            <Link
              className="group relative aspect-[4/5] overflow-hidden bg-[#eeeae2]"
              href={categoryHref(category.slug)}
              key={category.id}
            >
              {category.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- admin-supplied image
                <img
                  src={category.imageUrl}
                  alt=""
                  className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
              <div className="absolute inset-x-5 bottom-5 text-white">
                <h2 className="font-[var(--font-heading)] text-3xl">{category.name}</h2>
                {category.description && (
                  <p className="mt-1 text-xs text-white/80">{category.description}</p>
                )}
                <span className="mt-4 inline-block text-[10px] uppercase tracking-[0.14em]">
                  Explore →
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
