import { storefrontCategoryPath } from "@sheetal/shared";

export type RedirectType = "custom" | "home" | "category" | "product" | "page";
export type PickerType = Exclude<RedirectType, "custom" | "home">;

export const staticPages = [
  { label: "About us", href: "/about" },
  { label: "Contact", href: "/contact" },
  { label: "FAQ", href: "/faq" },
  { label: "Privacy policy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
] as const;

export function inferRedirectType(destination: string | null, categorySlugs: readonly string[] = []): RedirectType {
  if (destination === "/") return "home";
  if (destination && /^\/category\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(destination))
    return "category";
  if (destination && /^\/products\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(destination))
    return "product";
  if (
    destination &&
    (/^\/pages\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(destination) ||
      staticPages.some((page) => page.href === destination))
  )
    return "page";
  if (destination && categorySlugs.some((slug) => storefrontCategoryPath(slug) === destination))
    return "category";
  return "custom";
}

export function redirectPath(type: PickerType, slug: string) {
  if (type === "category") return storefrontCategoryPath(slug);
  const prefix =
    type === "product" ? "products" : "pages";
  return `/${prefix}/${encodeURIComponent(slug)}`;
}

