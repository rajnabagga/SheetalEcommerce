"use client";

import { Grid3X3, List, ListFilter, SlidersHorizontal, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/storefront-api";
import {
  LiveProductCard,
  type LiveProduct,
} from "@/components/storefront/live-product-card";

type Category = { id: string; slug: string; name: string };
const pageSize = 24;

export function LiveProductCatalog({
  query,
  initialSort,
  shopLayout = false,
}: {
  query?: string;
  initialSort?: string;
  shopLayout?: boolean;
}) {
  const [sort, setSort] = useState(initialSort === "new" ? "new" : "featured");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoryError, setCategoryError] = useState(false);
  const [items, setItems] = useState<LiveProduct[] | null>(null);
  const [error, setError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [layout, setLayout] = useState<"grid" | "list">("grid");

  useEffect(() => {
    let active = true;
    apiGet<Category[]>("/categories")
      .then((data) => {
        if (active) setCategories(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load catalog categories:", caught);
        if (active) setCategoryError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      limit: String(pageSize),
      page: "1",
      sort: sort === "new" ? "newest" : sort,
    });
    if (sort === "new") params.set("newArrival", "true");
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    apiGet<LiveProduct[]>(`/products?${params}`)
      .then((data) => {
        if (active) {
          setItems(data);
          setPage(1);
          setHasMore(data.length === pageSize);
        }
      })
      .catch((caught: unknown) => {
        console.error("Could not load catalog products:", caught);
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [query, category, sort]);

  async function loadMore() {
    setLoadingMore(true);
    setMoreError(false);
    const params = new URLSearchParams({
      limit: String(pageSize),
      page: String(page + 1),
      sort: sort === "new" ? "newest" : sort,
    });
    if (sort === "new") params.set("newArrival", "true");
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    try {
      const data = await apiGet<LiveProduct[]>(`/products?${params}`);
      setItems((current) => [...(current ?? []), ...data]);
      setPage((current) => current + 1);
      setHasMore(data.length === pageSize);
    } catch (caught) {
      console.error("Could not load more catalog products:", caught);
      setMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  function resetResults() {
    setItems(null);
    setError(false);
    setMoreError(false);
    setHasMore(false);
  }

  const categorySelect = (
    <select
      disabled={loadingMore || categories === null}
      value={category}
      onChange={(event) => {
        resetResults();
        setCategory(event.target.value);
      }}
      className={shopLayout ? "mt-3 min-h-10 w-full rounded border border-[#d1d5db] bg-white px-3 text-sm" : "min-h-10 bg-transparent px-2"}
    >
      <option value="">All pieces</option>
      {categories?.map((item) => (
        <option key={item.id} value={item.slug}>
          {item.name}
        </option>
      ))}
    </select>
  );
  const sortSelect = (
    <select
      aria-label="Sort products"
      disabled={loadingMore}
      value={sort}
      onChange={(event) => {
        resetResults();
        setSort(event.target.value);
      }}
      className={shopLayout ? "max-w-[150px] bg-transparent py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#8a5a14]" : "min-h-10 bg-transparent px-2"}
    >
      <option value="featured">Featured</option>
      <option value="newest">Newest</option>
      <option value="new">New arrivals</option>
      <option value="price_asc">Price: low to high</option>
      <option value="price_desc">Price: high to low</option>
      <option value="name">Name</option>
    </select>
  );

  return (
    <>
      {shopLayout ? (
        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-y border-[#e9d8bd] py-4">
          <Dialog.Root>
            <Dialog.Trigger asChild>
              <button type="button" className="inline-flex min-h-9 items-center gap-2 text-sm text-[#202020] hover:text-[#8a5a14]">
                <SlidersHorizontal size={17} aria-hidden="true" /> Filters
                {category && <span className="text-xs text-[#8a5a14]">(active)</span>}
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/55" />
              <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-[81] flex w-full max-w-[375px] flex-col bg-white shadow-xl outline-none">
                <div className="flex items-center justify-between px-7 pt-8">
                  <Dialog.Title className="text-2xl font-medium uppercase tracking-wide text-black">Filters</Dialog.Title>
                  <Dialog.Close asChild>
                    <button type="button" aria-label="Close filters" className="rounded p-1 text-[#98a2b3] hover:text-black"><X size={21} /></button>
                  </Dialog.Close>
                </div>
                <div className="px-7 py-7">
                  <label className="block border-b border-[#d1d5db] pb-5 text-base font-medium text-[#151515]">
                    Category
                    {categorySelect}
                  </label>
                  {!categories && !categoryError && <p role="status" className="mt-3 text-sm text-[#667085]">Loading categories…</p>}
                  {categoryError && <p role="alert" className="mt-3 text-sm text-rose-700">Categories could not be loaded.</p>}
                  {category && <button type="button" disabled={loadingMore} onClick={() => { resetResults(); setCategory(""); }} className="mt-5 text-sm underline disabled:opacity-50">Clear category</button>}
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <label className="inline-flex items-center gap-2 text-sm text-[#202020]">
            <ListFilter size={17} aria-hidden="true" />
            <span>Sort by</span>
            {sortSelect}
          </label>
          <div className="ml-auto flex items-center gap-1 border-l border-[#e5e2dc] pl-3 sm:ml-0" role="group" aria-label="Product view">
            <button type="button" aria-label="Grid view" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")} className={`rounded p-2 ${layout === "grid" ? "text-[#202020]" : "text-[#a2a2a2]"}`}><Grid3X3 size={19} /></button>
            <button type="button" aria-label="List view" aria-pressed={layout === "list"} onClick={() => setLayout("list")} className={`rounded p-2 ${layout === "list" ? "text-[#202020]" : "text-[#a2a2a2]"}`}><List size={20} /></button>
          </div>
        </div>
      ) : <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-y border-[#e9e6de] py-4">
        <label className="text-xs text-[#696a62]">
          Category {categorySelect}
        </label>
        <label className="text-xs text-[#696a62]">
          Sort {sortSelect}
        </label>
      </div>}
      {!shopLayout && categoryError && (
        <p role="alert" className="mb-4 text-sm text-rose-700">
          Categories could not be loaded.
        </p>
      )}
      {error ? (
        <p role="alert" className={`${shopLayout ? "mt-8 " : ""}text-sm text-rose-700`}>
          Products could not be loaded. Please try again later.
        </p>
      ) : !items ? (
        <p role="status" className={shopLayout ? "mt-8" : ""}>Loading products…</p>
      ) : items.length === 0 ? (
        <p className={`${shopLayout ? "mt-8 " : ""}border border-dashed border-[#d9d6cd] px-6 py-16 text-center`}>
          No pieces found.
        </p>
      ) : (
        <>
          <ul className={layout === "list" ? "mt-8 grid gap-5" : `${shopLayout ? "mt-8 " : ""}grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 lg:grid-cols-4`}>
            {items.map((product) => (
              <li key={product.id}>
                <LiveProductCard product={product} layout={layout} rounded />
              </li>
            ))}
          </ul>
          {moreError && (
            <p role="alert" className="mt-4 text-sm text-rose-700">
              More products could not be loaded.
            </p>
          )}
          {hasMore && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={loadMore}
              className="mt-8 border border-[#35483a] px-6 py-3 text-sm disabled:opacity-50"
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </>
      )}
    </>
  );
}
