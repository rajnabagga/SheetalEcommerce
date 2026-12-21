"use client";

import Link from "next/link";
import { storefrontProductPath } from "@sheetal/shared";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  categoryHref,
  categoryTagHref,
  type NavigationCategory,
} from "@/lib/category-navigation";
import { fuzzyMatches } from "@/lib/fuzzy-match";
import { apiGet } from "@/lib/storefront-api";
import { formatPrice } from "@/lib/products";
import type { LiveProduct } from "./live-product-card";

const HISTORY_KEY = "sheetal-search-history";
const HISTORY_LIMIT = 6;

function readHistory(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

const sectionHeading = "text-[17px] text-[#111]";
const underlined =
  "text-[15px] text-[#7a6224] underline underline-offset-4 decoration-[#a98d46]";

type CollectionTile = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
};

export function SearchPanel({
  categories,
  onClose,
}: {
  categories: NavigationCategory[] | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<string[]>(readHistory);
  const [trending, setTrending] = useState<LiveProduct[] | null>(null);
  const [results, setResults] = useState<{ term: string; items: LiveProduct[] } | null>(
    null,
  );
  const [debounced, setDebounced] = useState("");
  const [collections, setCollections] = useState<CollectionTile[] | null>(null);
  const term = query.trim();
  const searching = term.length > 0;
  const resultsReady = searching && results?.term === term;
  const shown = searching ? (resultsReady ? results.items : null) : trending;
  const suggestedCategories = searching
    ? (categories ?? [])
        .filter((category) => fuzzyMatches(term, category.name))
        .slice(0, 4)
    : [];

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiGet<CollectionTile[]>("/categories")
      .then((data) => {
        if (!cancelled) setCollections(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load collections:", caught);
        if (!cancelled) setCollections([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term), 250);
    return () => window.clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    if (!debounced) return;
    let cancelled = false;
    apiGet<LiveProduct[]>(`/products?q=${encodeURIComponent(debounced)}&limit=6`)
      .then((data) => {
        if (!cancelled) setResults({ term: debounced, items: data });
      })
      .catch((caught: unknown) => {
        console.error("Could not search products:", caught);
        if (!cancelled) setResults({ term: debounced, items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  useEffect(() => {
    let cancelled = false;
    apiGet<LiveProduct[]>("/products?trending=true&limit=6")
      .then((data) => {
        if (!cancelled) setTrending(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load trending products:", caught);
        if (!cancelled) setTrending([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  function remember(term: string) {
    const next = [term, ...readHistory().filter((item) => item !== term)].slice(
      0,
      HISTORY_LIMIT,
    );
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const term = query.trim();
    if (!term) return;
    remember(term);
    onClose();
    router.push(`/search?q=${encodeURIComponent(term)}`);
  }

  function clearHistory() {
    localStorage.removeItem(HISTORY_KEY);
    setHistory([]);
  }

  return (
    <div
      id="header-search"
      className="absolute inset-x-0 top-full z-30 search-scroll max-h-[calc(100vh-125px)] overflow-y-auto bg-gradient-to-br from-[#c9fbd6] via-[#e8f9cf] to-[#c9fbd6] px-4 pb-8 pt-8 text-[#243d30] shadow-2xl sm:px-12"
    >
      <button
        type="button"
        aria-label="Close search"
        onClick={onClose}
        className="absolute right-6 top-5 flex size-9 items-center justify-center text-[#4b5563] hover:text-black"
      >
        <X size={22} strokeWidth={1.4} />
      </button>
      <form
        role="search"
        onSubmit={submit}
        className="mx-auto flex h-11 max-w-[1050px] items-center gap-3 rounded-lg border border-[#c8b162] bg-[#fbfbe9] px-4"
      >
        <Search size={19} className="shrink-0 text-[#6b7280]" aria-hidden="true" />
        <label className="sr-only" htmlFor="site-search">
          Search products
        </label>
        <input
          id="site-search"
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="I'm Looking for..."
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#9ca3af]"
          type="search"
          autoComplete="off"
        />
      </form>

      <div className="mx-auto mt-10 grid max-w-[1150px] gap-8 rounded-2xl bg-[#fbfffa] p-6 sm:p-10 lg:grid-cols-[300px_1fr]">
        <div className="space-y-8 search-scroll lg:max-h-[440px] lg:overflow-y-auto lg:pr-4">
          {searching && (
            <section>
              <h2 className="text-[13px] font-semibold text-[#243d30]">Suggestions:</h2>
              <ul className="mt-2 space-y-2">
                {suggestedCategories.map((category) => (
                  <li key={category.id}>
                    <Link
                      href={categoryHref(category.slug)}
                      onClick={onClose}
                      className="flex items-center justify-between text-[17px] text-[#111]"
                    >
                      <span>{category.name}</span>
                      <span className="text-xs text-[#9a9db5]">Category</span>
                    </Link>
                  </li>
                ))}
                {(resultsReady ? results.items : []).slice(0, 3).map((product) => (
                  <li key={product.id}>
                    <Link
                      href={storefrontProductPath(product)}
                      onClick={onClose}
                      className="flex items-center justify-between gap-3 text-[17px] text-[#111]"
                    >
                      <span className="truncate">{product.name}</span>
                      <span className="text-xs text-[#9a9db5]">Product</span>
                    </Link>
                  </li>
                ))}
                {suggestedCategories.length === 0 &&
                  !(resultsReady && results.items.length) && (
                    <li className="text-sm text-[#9a9db5]">No suggestions.</li>
                  )}
              </ul>
            </section>
          )}
          <section>
            <h2 className={sectionHeading}>Popular Searches:</h2>
            <p className="mt-1 text-[15px] leading-6 text-[#9a9db5]">
              Browse our most loved categories.
            </p>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-3 border-t border-[#8d93b5] pt-4">
              {(categories ?? []).map((category) => (
                <Link
                  key={category.id}
                  href={categoryHref(category.slug)}
                  onClick={onClose}
                  className={underlined}
                >
                  {category.name}
                </Link>
              ))}
            </div>
          </section>
          <section className="border-t border-[#e5e7eb] pt-6">
            <div className="flex items-baseline justify-between">
              <h2 className={sectionHeading}>Search History:</h2>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={clearHistory}
                  className="text-xs text-[#7a6224] underline"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="mt-1 text-[15px] leading-6 text-[#9a9db5]">
              you searched below keywords in the last session
            </p>
            <ul className="mt-2 space-y-3 border-t border-[#8d93b5] pt-4">
              {history.length === 0 && (
                <li className="text-sm text-[#9a9db5]">No recent searches.</li>
              )}
              {history.map((entry) => (
                <li key={entry}>
                  <Link
                    href={`/search?q=${encodeURIComponent(entry)}`}
                    onClick={onClose}
                    className={`${underlined} inline-flex items-center gap-2`}
                  >
                    <Search size={12} aria-hidden="true" />
                    {entry}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="search-scroll min-w-0 lg:max-h-[440px] lg:overflow-y-auto lg:pr-3">
          <div className="flex items-center gap-4">
            <h2 className={`${sectionHeading} shrink-0`}>
              {searching ? `Trending Products for "${term}":` : "Trending Products:"}
            </h2>
            <span className="h-px flex-1 bg-[#e5e7eb]" />
          </div>
          {shown === null ? (
            <p role="status" className="mt-6 text-sm text-[#6b7280]">
              Loading…
            </p>
          ) : shown.length === 0 ? (
            <p className="mt-6 text-sm text-[#6b7280]">
              {searching
                ? `No products found for "${term}".`
                : "No trending products yet."}
            </p>
          ) : (
            <ul className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3">
              {shown.slice(0, 6).map((product) => {
                const image =
                  product.images.find((item) => item.isPrimary) ?? product.images[0];
                const href = storefrontProductPath(product);
                const price = Number(product.price);
                const compareAt =
                  product.compareAtPrice === null
                    ? null
                    : Number(product.compareAtPrice);
                const discount =
                  compareAt !== null && compareAt > price
                    ? Math.round(((compareAt - price) / compareAt) * 100)
                    : null;
                return (
                  <li key={product.id} className="flex flex-col">
                    <Link href={href} onClick={onClose}>
                      <div className="aspect-[3/4] overflow-hidden rounded-2xl bg-[#eeeae2]">
                        {image && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={image.url}
                            alt={image.altText ?? product.name}
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <p className="mt-2 line-clamp-2 text-[15px] leading-5 text-[#111]">
                        {product.name}
                      </p>
                    </Link>
                    <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
                      <span className="font-semibold text-[#111]">
                        {formatPrice(price)}
                      </span>
                      {discount !== null && compareAt !== null && (
                        <>
                          <span className="text-[#9ca3af] line-through">
                            {formatPrice(compareAt)}
                          </span>
                          <span className="font-semibold text-[#b9895b]">
                            {discount}% OFF
                          </span>
                        </>
                      )}
                    </p>
                    <Link
                      href={href}
                      onClick={onClose}
                      className="mt-2 self-start border-b border-[#111] pr-2 text-xs uppercase tracking-wide text-[#111]"
                    >
                      View detail
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {searching && (
            <div className="mt-8 text-center">
              <Link
                href={`/search?q=${encodeURIComponent(term)}`}
                onClick={() => {
                  remember(term);
                  onClose();
                }}
                className="inline-flex min-h-11 items-center border border-[#111] px-10 text-xs uppercase tracking-[0.16em] text-[#111] hover:bg-[#111] hover:text-white"
              >
                View all results for �{term}�
              </Link>
            </div>
          )}
          <div className="mt-10 flex items-center gap-4">
            <h2 className={`${sectionHeading} shrink-0`}>Collections:</h2>
            <span className="h-px flex-1 bg-[#e5e7eb]" />
          </div>
          {collections === null ? (
            <p role="status" className="mt-5 text-sm text-[#9a9db5]">
              Loading�
            </p>
          ) : collections.length === 0 ? (
            <p className="mt-5 text-sm text-[#9a9db5]">No collections yet.</p>
          ) : (
            <>
              <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {collections.map((collection) => (
                  <li key={collection.id}>
                    <Link
                      href={categoryHref(collection.slug)}
                      onClick={onClose}
                      className="relative block aspect-[3/4] overflow-hidden rounded-2xl bg-[#eeeae2]"
                    >
                      {collection.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={collection.imageUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      )}
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-3 pt-10 text-center text-lg text-white">
                        {collection.name}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="mt-8 text-center">
                <Link
                  href="/categories"
                  onClick={onClose}
                  className="inline-flex min-h-11 items-center rounded-sm border border-[#111] px-10 text-xs uppercase tracking-[0.16em] text-[#111] hover:bg-[#111] hover:text-white"
                >
                  View all collections
                </Link>
              </div>
            </>
          )}{" "}
        </section>
      </div>
    </div>
  );
}
