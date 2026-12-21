import Link from "next/link";
import { PageIntro } from "@/components/storefront/page-intro";
import { LiveProductCatalog } from "@/components/storefront/live-product-catalog";

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";

  return (
    <div className="mx-auto max-w-[1320px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="A good place to start"
        title={query ? `For “${query}”` : "What are you looking for?"}
        description={
          query
            ? "Explore matching pieces in the collection."
            : "Search by piece, category, or color."
        }
        breadcrumbs={[{ label: "Search" }]}
      />
      <form
        action="/search"
        method="get"
        className="mt-7 flex max-w-[520px] border-b border-[#a5a69c]"
      >
        <label className="sr-only" htmlFor="search-page-query">
          Search the collection
        </label>
        <input
          className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#85857d]"
          defaultValue={query}
          id="search-page-query"
          name="q"
          maxLength={160}
          placeholder="Try linen, bags, or accessories"
          type="search"
        />
        <button
          className="px-3 text-[10px] font-medium uppercase tracking-[0.13em] text-[#35483a]"
          type="submit"
        >
          Search
        </button>
      </form>
      <div className="mt-8">
        {query.length > 160 ? (
          <p role="alert">Search terms must be 160 characters or fewer.</p>
        ) : query ? (
          <LiveProductCatalog key={query} query={query} />
        ) : (
          <div className="border border-dashed border-[#d9d6cd] px-6 py-14 text-center">
            <p className="font-[var(--font-heading)] text-2xl text-[#35483a]">
              Try a search to find your next favorite.
            </p>
            <Link
              className="mt-4 inline-flex text-xs text-[#687661] underline underline-offset-4"
              href="/products"
            >
              Or browse all pieces
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
