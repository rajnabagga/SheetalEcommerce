export const API_VERSION = "v1";
export const API_PREFIX = `/api/${API_VERSION}`;

export function resolveApiBaseUrl(value: string | undefined, environment: string | undefined) {
  const configured = value?.trim();
  if (!configured && environment === "production") {
    throw new Error("NEXT_PUBLIC_API_BASE_URL must be configured for production.");
  }

  const input = configured || "http://localhost:4000/api/v1";
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("NEXT_PUBLIC_API_BASE_URL must be a valid API URL.");
  }

  const pathname = url.pathname.replace(/\/+$/, "");
  const localHost = url.hostname === "localhost" ||
    url.hostname.endsWith(".localhost") ||
    url.hostname === "[::1]" ||
    url.hostname === "0.0.0.0" ||
    /^127\./.test(url.hostname);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username || url.password || url.search || url.hash ||
    !pathname.endsWith("/api/v1") ||
    (environment === "production" && (url.protocol !== "https:" || localHost))
  ) {
    throw new Error("NEXT_PUBLIC_API_BASE_URL must be an HTTP(S) API URL ending in /api/v1; production requires HTTPS and a non-loopback host.");
  }
  return `${url.origin}${pathname}`;
}

const reservedStorefrontSlugs = new Set([
  "about", "account", "articles", "banners", "cart", "categories", "category",
  "checkout", "contact", "data-deletion", "faq", "forgot-password", "login", "my-account",
  "newsletter", "pages", "privacy", "privacy-policy", "products", "register", "reset-password",
  "search", "staff-invitation", "terms", "track-order", "verify-email", "wishlist",
]);

export function isReservedCategorySlug(slug: string) {
  return reservedStorefrontSlugs.has(slug.toLowerCase());
}

export function storefrontCategoryPath(slug: string) {
  const encoded = encodeURIComponent(slug);
  return isReservedCategorySlug(slug) ? `/category/${encoded}` : `/${encoded}`;
}

export function productNameUrlBase(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 200).replace(/^-+|-+$/g, "");
}

export function productUrlSlug(base: string, id: string, taken: boolean) {
  if (!base) return `product--${id}`;
  return taken ? `${base}--${id}` : base;
}

export type ProductUrlData = {
  slug: string;
  urlSlug: string;
  categories: { category: { slug: string; isActive: boolean; deletedAt: Date | string | null } }[];
};

export function storefrontProductPath(product: ProductUrlData) {
  const category = product.categories
    .map((entry) => entry.category)
    .filter((item) => item.isActive && !item.deletedAt && !isReservedCategorySlug(item.slug))
    .sort((a, b) => a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)[0];
  return category
    ? `/${encodeURIComponent(category.slug)}/${encodeURIComponent(product.urlSlug)}`
    : `/products/${encodeURIComponent(product.slug)}`;
}
