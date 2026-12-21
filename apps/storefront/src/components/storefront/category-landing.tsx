"use client";

import { Grid3X3, List, ListFilter, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { useEffect, useState, useTransition } from "react";
import {
  CategoryBanner,
  type CategoryDetails,
} from "@/components/storefront/category-banner";
import {
  LiveProductCard,
  type LiveProduct,
} from "@/components/storefront/live-product-card";
import {
  categoryPriceSchema,
  categoryProductsPath,
  categorySortSchema,
  type CategoryFilters,
  type CategorySort,
} from "@/lib/category-catalog";
import { CategoryFilterDrawer } from "@/components/storefront/category-filter-drawer";
import { categoryHref, categoryTagHref } from "@/lib/category-navigation";
import { apiGet, apiGetPage, StorefrontApiError } from "@/lib/storefront-api";

type ProductsResult = {
  key: string;
  products: LiveProduct[];
  page: number;
  hasMore: boolean;
  total: number;
  error: boolean;
};

export function CategoryLanding({ slug, tag }: { slug: string; tag?: string }) {
  const router = useRouter();
  const [category, setCategory] = useState<
    CategoryDetails | "missing" | "error" | null
  >(null);
  const [products, setProducts] = useState<ProductsResult | null>(null);
  const [sort, setSort] = useState<CategorySort>("featured");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [minInput, setMinInput] = useState("");
  const [maxInput, setMaxInput] = useState("");
  const [price, setPrice] = useState({ minPrice: "", maxPrice: "" });
  const [filters, setFilters] = useState<CategoryFilters>({
    sizes: [],
    colors: [],
    ratings: [],
    availability: "",
  });
  const [priceError, setPriceError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreErrorKey, setMoreErrorKey] = useState<string | null>(null);
  const [navigating, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    apiGet<CategoryDetails>(`/categories/${encodeURIComponent(slug)}`)
      .then((data) => {
        if (active) setCategory(data);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof StorefrontApiError && caught.status === 404) {
          setCategory("missing");
        } else {
          console.error("Could not load category:", caught);
          setCategory("error");
        }
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const categoryData = typeof category === "object" ? category : null;
  const selectedTag = categoryData?.tags.find((item) => item.id === tag);
  const invalidTag = Boolean(categoryData && tag && !selectedTag);
  const requestKey =
    categoryData && !invalidTag
      ? categoryProductsPath({ slug, page: 1, tag, sort, filters, ...price })
      : null;

  useEffect(() => {
    if (!requestKey) return;
    let active = true;
    apiGetPage<LiveProduct>(requestKey)
      .then(({ data, meta }) => {
        if (active)
          setProducts({
            key: requestKey,
            products: data,
            page: 1,
            hasMore: meta.page < meta.totalPages,
            total: meta.total,
            error: false,
          });
      })
      .catch((caught: unknown) => {
        console.error("Could not load category products:", caught);
        if (active)
          setProducts({
            key: requestKey,
            products: [],
            page: 1,
            hasMore: false,
            total: 0,
            error: true,
          });
      });
    return () => {
      active = false;
    };
  }, [requestKey]);

  const current = products?.key === requestKey ? products : null;

  async function loadMore() {
    if (!current || !requestKey) return;
    setLoadingMore(true);
    setMoreErrorKey(null);
    try {
      const { data: next, meta } = await apiGetPage<LiveProduct>(
        categoryProductsPath({
          slug,
          page: current.page + 1,
          tag,
          sort,
          filters,
          ...price,
        }),
      );
      setProducts((previous) =>
        previous?.key === requestKey
          ? {
              ...previous,
              products: [...previous.products, ...next],
              page: previous.page + 1,
              hasMore: meta.page < meta.totalPages,
              total: meta.total,
            }
          : previous,
      );
    } catch (caught: unknown) {
      console.error("Could not load more category products:", caught);
      setMoreErrorKey(requestKey);
    } finally {
      setLoadingMore(false);
    }
  }

  function changeTag(value: string) {
    startTransition(() => {
      router.replace(value ? categoryTagHref(slug, value) : categoryHref(slug), {
        scroll: false,
      });
    });
  }

  function applyPrice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = categoryPriceSchema.safeParse({
      minPrice: minInput,
      maxPrice: maxInput,
    });
    if (!parsed.success) {
      setPriceError(parsed.error.issues[0]?.message ?? "Enter a valid price range.");
      return;
    }
    setPriceError("");
    setMoreErrorKey(null);
    setPrice(parsed.data);
  }

  function clearFilters() {
    setMinInput("");
    setMaxInput("");
    setPrice({ minPrice: "", maxPrice: "" });
    setFilters({ sizes: [], colors: [], ratings: [], availability: "" });
    setPriceError("");
    setMoreErrorKey(null);
    if (tag) changeTag("");
  }

  if (category === "error")
    return (
      <p role="alert" className="mx-auto max-w-[1320px] px-5 py-16 text-rose-700">
        This category could not be loaded. Please try again later.
      </p>
    );
  if (!category)
    return (
      <p role="status" className="mx-auto max-w-[1320px] px-5 py-16">
        Loading category…
      </p>
    );
  if (category === "missing")
    return (
      <div className="mx-auto max-w-[1320px] px-5 py-16">
        <h1 className="font-[var(--font-heading)] text-3xl text-[#35483a]">
          Category not found
        </h1>
        <Link href="/products" className="mt-4 inline-block underline">
          Explore the shop
        </Link>
      </div>
    );

  const disabled = loadingMore || navigating;
  const filtered = Boolean(
    tag ||
    price.minPrice ||
    price.maxPrice ||
    filters.sizes.length ||
    filters.colors.length ||
    filters.ratings.length ||
    filters.availability,
  );

  return (
    <div>
      <CategoryBanner category={category} />
      <section className="border-b border-[#e9d8bd] px-5 py-8 text-center sm:py-10">
        <h1 className="font-[var(--font-heading)] text-3xl text-[#70450e] sm:text-4xl">
          {category.name}
        </h1>
        <nav
          aria-label="Breadcrumb"
          className="mt-3 text-sm tracking-[0.12em] text-[#aa9782]"
        >
          <Link href="/" className="hover:text-[#70450e]">
            Home
          </Link>
          <span aria-hidden="true" className="mx-3">
            /
          </span>
          <span aria-current="page">{category.name}</span>
        </nav>
      </section>
      <div className="mx-auto max-w-[1500px] px-5 pb-16 sm:px-8 lg:px-10">
        {category.description && (
          <p className="mx-auto max-w-[800px] py-10 text-center text-sm leading-7 text-[#596579] sm:py-14 sm:text-base">
            {category.description}
          </p>
        )}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 border-y border-[#e9d8bd] py-4 ${category.description ? "" : "mt-10"}`}
        >
          <Dialog.Root open={filtersOpen} onOpenChange={setFiltersOpen}>
            <Dialog.Trigger asChild>
              <button
                type="button"
                className="inline-flex min-h-9 items-center gap-2 text-sm text-[#202020] hover:text-[#8a5a14]"
              >
                <SlidersHorizontal size={17} /> Filters
                {filtered && <span className="text-xs text-[#8a5a14]">(active)</span>}
              </button>
            </Dialog.Trigger>
            <CategoryFilterDrawer
              open={filtersOpen}
              category={category}
              tag={tag}
              filters={filters}
              setFilters={setFilters}
              changeTag={changeTag}
              disabled={disabled}
              total={current && !current.error && !navigating ? current.total : null}
              resultsError={Boolean(current?.error || invalidTag)}
              minInput={minInput}
              maxInput={maxInput}
              setMinInput={setMinInput}
              setMaxInput={setMaxInput}
              priceError={priceError}
              applyPrice={applyPrice}
              clearFilters={clearFilters}
            />
          </Dialog.Root>
          <label className="inline-flex items-center gap-2 text-sm text-[#202020]">
            <ListFilter size={17} aria-hidden="true" />
            <span>Sort by</span>
            <select
              aria-label="Sort products"
              value={sort}
              disabled={disabled}
              onChange={(event) => {
                setMoreErrorKey(null);
                setSort(categorySortSchema.parse(event.target.value));
              }}
              className="max-w-[150px] bg-transparent py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#8a5a14]"
            >
              <option value="featured">Featured</option>
              <option value="newest">Newest</option>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
              <option value="name">Name</option>
            </select>
          </label>
          <div
            className="flex items-center gap-1 border-l border-[#e5e2dc] pl-3"
            role="group"
            aria-label="Product view"
          >
            <button
              type="button"
              aria-label="Grid view"
              aria-pressed={layout === "grid"}
              onClick={() => setLayout("grid")}
              className={`rounded p-2 ${layout === "grid" ? "text-[#202020]" : "text-[#a2a2a2]"}`}
            >
              <Grid3X3 size={19} />
            </button>
            <button
              type="button"
              aria-label="List view"
              aria-pressed={layout === "list"}
              onClick={() => setLayout("list")}
              className={`rounded p-2 ${layout === "list" ? "text-[#202020]" : "text-[#a2a2a2]"}`}
            >
              <List size={20} />
            </button>
          </div>
        </div>
        {tag && (
          <p className="mt-5 text-sm text-[#667168]">
            {selectedTag
              ? `Filtered by ${selectedTag.label}`
              : "This attribute is unavailable."}{" "}
            <button
              type="button"
              onClick={() => changeTag("")}
              disabled={disabled}
              className="underline"
            >
              Clear attribute
            </button>
          </p>
        )}
        {navigating ? (
          <p role="status" className="mt-8">
            Updating category filter…
          </p>
        ) : invalidTag ? (
          <p className="mt-8 text-sm">
            Clear the unavailable attribute to see products.
          </p>
        ) : !current ? (
          <p role="status" className="mt-8">
            Loading products…
          </p>
        ) : current.error ? (
          <p role="alert" className="mt-8 text-sm text-rose-700">
            Products could not be loaded. Please try again later.
          </p>
        ) : current.products.length === 0 ? (
          <p className="mt-8 border border-dashed border-[#d9d6cd] px-6 py-16 text-center text-sm text-[#77776f]">
            {filtered
              ? "No products match your filters."
              : "No products are available in this category yet."}
          </p>
        ) : (
          <ul
            className={
              layout === "grid"
                ? "mt-8 grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 lg:grid-cols-4"
                : "mt-8 grid gap-5"
            }
          >
            {current.products.map((product) => (
              <li key={product.id}>
                <LiveProductCard product={product} layout={layout} rounded />
              </li>
            ))}
          </ul>
        )}
        {moreErrorKey === requestKey && current && (
          <p role="alert" className="mt-6 text-sm text-rose-700">
            More products could not be loaded. Please try again.
          </p>
        )}
        {!navigating && current?.hasMore && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={loadMore}
            className="mt-8 border border-[#35483a] px-7 py-3 text-sm text-[#35483a] hover:bg-[#35483a] hover:text-white disabled:opacity-50"
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        )}
      </div>
    </div>
  );
}
