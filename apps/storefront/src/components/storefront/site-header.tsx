"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  Heart,
  Menu,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCartConfirmationStore, useCartStore } from "@/lib/cart-store";
import {
  categoryHref,
  categoryTagHref,
  visibleCategoryCount,
  type NavigationCategory,
} from "@/lib/category-navigation";
import { apiGet } from "@/lib/storefront-api";
import { useWishlistStore } from "@/lib/wishlist-store";
import { AccountMenu } from "./account-menu";
import { SearchPanel } from "./search-panel";

const referenceCollections = [
  { label: "Sofa Collection", href: "/search?q=sofa" },
  { label: "Suits", href: "/search?q=suits" },
  { label: "Lehenga", href: "/search?q=lehenga" },
  { label: "Sarees", href: "/search?q=sarees" },
  { label: "Kurta Sets", href: "/search?q=kurta" },
  { label: "Kaftan", href: "/search?q=kaftan" },
  { label: "Dresses", href: "/search?q=dresses" },
];

const existingLinks = [
  { label: "Shop all", href: "/products" },
  { label: "New arrivals", href: "/products?sort=new" },
  { label: "Clothing", href: categoryHref("clothing") },
  { label: "Bags", href: categoryHref("bags") },
  { label: "Accessories", href: categoryHref("accessories") },
  { label: "Our story", href: "/about" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [expandedOverflow, setExpandedOverflow] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [categories, setCategories] = useState<NavigationCategory[] | null>(null);
  const [categoriesError, setCategoriesError] = useState(false);
  const [visibleCount, setVisibleCount] = useState<number | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const cartCount = useCartStore((state) =>
    state.items.reduce((total, item) => total + item.quantity, 0),
  );
  const wishlistCount = useWishlistStore((state) => state.productIds.length);
  const addedProduct = useCartConfirmationStore((state) => state.productName);
  const dismissCartConfirmation = useCartConfirmationStore((state) => state.dismiss);

  useEffect(() => {
    dismissCartConfirmation();
  }, [pathname, dismissCartConfirmation]);

  useEffect(() => {
    if (!addedProduct) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissCartConfirmation();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [addedProduct, dismissCartConfirmation]);

  useEffect(() => {
    let cancelled = false;
    apiGet<NavigationCategory[]>("/categories/navigation")
      .then((data) => {
        if (!cancelled) setCategories(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load header categories:", caught);
        if (!cancelled) setCategoriesError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    if (!nav || !measure || !categories) return;
    const compute = () => {
      const available = nav.clientWidth;
      if (available === 0) return;
      const widths = [...measure.querySelectorAll<HTMLElement>("[data-measure-item]")].map(
        (element) => element.getBoundingClientRect().width,
      );
      const moreWidth =
        measure.querySelector<HTMLElement>("[data-measure-more]")?.getBoundingClientRect().width ?? 0;
      const count = visibleCategoryCount(widths, available, moreWidth);
      setVisibleCount(count);
      setActiveMenu((current) => {
        if (current === "more") return count === widths.length ? null : current;
        if (current && !categories.slice(0, count).some((category) => category.id === current)) return null;
        return current;
      });
    };
    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(nav);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [categories]);

  useEffect(() => {
    if (!activeMenu) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveMenu(null);
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [activeMenu]);

  const selectedCategory = categories?.find((category) => category.id === activeMenu);
  const groupedTags =
    selectedCategory?.tags.reduce<Record<string, NavigationCategory["tags"]>>(
      (groups, tag) => {
        (groups[tag.groupName] ??= []).push(tag);
        return groups;
      },
      {},
    ) ?? {};

  const visibleCategories = categories?.slice(0, visibleCount ?? categories.length) ?? [];
  const overflowCategories = categories?.slice(visibleCount ?? categories.length) ?? [];

  const closeMenus = () => {
    setActiveMenu(null);
    setExpandedOverflow(null);
    setMenuOpen(false);
    setSearchOpen(false);
  };

  return (
    <header
      className="sticky top-0 z-40 bg-[#16322c] text-[#c2b06a]"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          const panel =
            event.target instanceof Element
              ? event.target.closest(
                  "#desktop-mega-menu, #desktop-more-menu, #header-search, #mobile-navigation",
                )
              : null;
          if (panel) {
            event.currentTarget
              .querySelector<HTMLButtonElement>(
                `[aria-controls="${panel.id}"][aria-expanded="true"]`,
              )
              ?.focus();
          }
          closeMenus();
        }
      }}
    >
      <div className="relative">
        <div className="mx-auto flex h-[95px] max-w-[1440px] items-center gap-2 px-4 sm:px-7 xl:gap-4 xl:px-10">
          <Link
            className="flex w-[72px] shrink-0 items-center justify-center sm:w-[100px]"
            href="/"
            aria-label="Sheetal home"
            onClick={closeMenus}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt="Studio By Sheetal"
              width={350}
              height={289}
              className="h-[82px] w-auto object-contain"
            />
          </Link>

          <nav
            ref={navRef}
            aria-label="Main navigation"
            className="hidden h-full min-w-0 flex-1 items-center xl:flex"
            onMouseEnter={() => setSearchOpen(false)}
            onMouseLeave={() => {
              setActiveMenu(null);
              setExpandedOverflow(null);
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                setActiveMenu(null);
            }}
          >
            {categories && (
              <div
                ref={measureRef}
                aria-hidden="true"
                className="pointer-events-none invisible absolute left-0 top-0 flex w-max whitespace-nowrap text-[16px] tracking-[0.06em]"
              >
                {categories.map((item) => (
                  <span
                    key={item.id}
                    data-measure-item
                    className="flex shrink-0 items-center"
                  >
                    <span className="flex max-w-52 items-center pl-8"><span className="truncate">{item.name}</span></span>
                    {item.tags.length > 0 && <span className="w-[27px]" />}
                  </span>
                ))}
                <span data-measure-more className="flex shrink-0 items-center gap-1.5 px-8">
                  More <span className="w-[15px]" />
                </span>
              </div>
            )}
            <div
              aria-label="Category menu"
              className="flex h-full min-w-0 flex-1 items-center justify-center overflow-hidden"
            >
              {categoriesError ? (
                <span role="alert" className="px-3 text-xs">
                  Categories could not be loaded.
                </span>
              ) : !categories ? (
                <span role="status" className="px-3 text-xs">
                  Loading categories…
                </span>
              ) : categories.length === 0 ? (
                <span className="px-3 text-xs">No categories available.</span>
              ) : (
                visibleCategories.map((item) => (
                  <div
                    className="flex h-full shrink-0 items-center"
                    key={item.id}
                    onMouseEnter={() =>
                      setActiveMenu(item.tags.length ? item.id : null)
                    }
                  >
                    <Link
                      className="flex h-full max-w-52 items-center pl-8 text-[16px] tracking-[0.06em] transition-colors hover:text-white focus-visible:text-white"
                      href={categoryHref(item.slug)}
                      onFocus={() => setActiveMenu(item.tags.length ? item.id : null)}
                      onClick={closeMenus}
                    >
                      <span className="truncate">{item.name}</span>
                    </Link>
                    {item.tags.length > 0 && (
                      <button
                        className="flex h-full items-center px-1.5 transition-colors hover:text-white"
                        type="button"
                        aria-label={`${activeMenu === item.id ? "Close" : "Open"} ${item.name} menu`}
                        aria-expanded={activeMenu === item.id}
                        aria-controls="desktop-mega-menu"
                        onClick={() =>
                          setActiveMenu((current) =>
                            current === item.id ? null : item.id,
                          )
                        }
                      >
                        <ChevronDown size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            {overflowCategories.length > 0 && (
              <div className="relative flex h-full shrink-0">
                <button
                  className="flex h-full items-center gap-1.5 px-8 text-[16px] tracking-[0.06em] transition-colors hover:text-white focus-visible:text-white"
                  type="button"
                  aria-expanded={activeMenu === "more"}
                  aria-controls="desktop-more-menu"
                  onMouseEnter={() => {
                    setExpandedOverflow(null);
                    setActiveMenu("more");
                  }}
                  onClick={() => {
                    setExpandedOverflow(null);
                    setActiveMenu((current) => (current === "more" ? null : "more"));
                  }}
                >
                  More <ChevronDown size={15} aria-hidden="true" className={activeMenu === "more" ? "rotate-180" : ""} />
                </button>
                {activeMenu === "more" && (
                  <div
                    id="desktop-more-menu"
                    className="absolute right-0 top-full max-h-[min(70vh,550px)] w-[350px] overflow-y-auto border border-[#c2b06a] bg-[#16322c]/95 px-6 py-5 text-[#c2b06a] shadow-xl [scrollbar-color:#c2b06a_#16322c] [scrollbar-width:thin]"
                  >
                    <ul>
                      {overflowCategories.map((item) => (
                        <li key={item.id} className="border-b border-white/20 last:border-b-0">
                          <div className="flex items-center gap-2">
                            <span aria-hidden="true" className="text-xs text-white">•</span>
                            <Link
                              className="min-w-0 flex-1 break-words py-3 text-[16px] hover:text-white focus-visible:text-white"
                              href={categoryHref(item.slug)}
                              onClick={closeMenus}
                            >
                              {item.name}
                            </Link>
                            {item.tags.length > 0 && (
                              <button
                                type="button"
                                className="flex size-9 shrink-0 items-center justify-center hover:text-white focus-visible:text-white"
                                aria-label={`${expandedOverflow === item.id ? "Hide" : "Show"} ${item.name} attributes`}
                                aria-expanded={expandedOverflow === item.id}
                                aria-controls={`overflow-category-${item.id}`}
                                onClick={() => setExpandedOverflow((current) => current === item.id ? null : item.id)}
                              >
                                <ChevronDown size={15} aria-hidden="true" className={expandedOverflow === item.id ? "rotate-180" : ""} />
                              </button>
                            )}
                          </div>
                          {expandedOverflow === item.id && item.tags.length > 0 && (
                            <ul id={`overflow-category-${item.id}`} className="space-y-2 pb-3 pl-5">
                              {item.tags.map((tag) => (
                                <li key={tag.id}>
                                  <Link
                                    className="block text-sm hover:text-white focus-visible:text-white"
                                    href={categoryTagHref(item.slug, tag.id)}
                                    onClick={closeMenus}
                                  >
                                    {tag.label}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            {selectedCategory && (
              <div
                id="desktop-mega-menu"
                className="absolute inset-x-0 top-full max-h-[min(70vh,600px)] overflow-y-auto border-b border-[#e4dac3] bg-[#fbf9f2] text-[#243d30] shadow-xl"
              >
                <div className="mx-auto max-w-[1200px] px-12 py-8">
                  <div className="grid grid-cols-4 gap-6">
                    {Object.entries(groupedTags).map(([group, tags]) => (
                      <div key={group}>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8a7540]">
                          {group}
                        </p>
                        <ul className="mt-3 space-y-2">
                          {tags.map((tag) => (
                            <li key={tag.id}>
                              <Link
                                className="text-sm hover:text-[#a37c2c] hover:underline"
                                href={categoryTagHref(selectedCategory.slug, tag.id)}
                                onClick={closeMenus}
                              >
                                {tag.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </nav>

          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              className="flex size-10 items-center justify-center transition-colors hover:text-white"
              aria-label={searchOpen ? "Close search" : "Open search"}
              aria-expanded={searchOpen}
              aria-controls="header-search"
              onClick={() => {
                setSearchOpen((open) => !open);
                setMenuOpen(false);
                setActiveMenu(null);
              }}
            >
              {searchOpen ? <X size={20} /> : <Search size={20} strokeWidth={1.6} />}
            </button>
            <AccountMenu onOpen={closeMenus} />
            <Link
              className="relative flex size-10 items-center justify-center transition-colors hover:text-white"
              href="/wishlist"
              aria-label={`Wishlist, ${wishlistCount} saved ${wishlistCount === 1 ? "item" : "items"}`}
              onClick={closeMenus}
            >
              <Heart size={21} strokeWidth={1.6} />
              {wishlistCount > 0 && (
                <span className="absolute right-0 top-0 flex size-4 items-center justify-center rounded-full bg-[#f7c343] text-[9px] text-[#112f23]">
                  {wishlistCount}
                </span>
              )}
            </Link>
            <div className="relative">
              <Link
                className="relative flex size-10 items-center justify-center transition-colors hover:text-white"
                href="/cart"
                aria-label={`Shopping bag, ${cartCount} ${cartCount === 1 ? "item" : "items"}`}
                onClick={closeMenus}
              >
                <ShoppingBag size={20} strokeWidth={1.6} />
                <span className="absolute right-0 top-0 flex size-4 items-center justify-center rounded-full bg-[#f7c343] text-[9px] text-[#112f23]">
                  {cartCount}
                </span>
              </Link>
              <div
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className="sr-only"
              >
                {addedProduct && `${addedProduct} added to cart.`}
              </div>
              {addedProduct && (
                <div className="absolute right-[-40px] top-[calc(100%+10px)] z-50 w-[360px] max-w-[calc(100vw-4rem)] rounded-2xl border border-[#e2d38c] bg-[#112f23] p-5 text-[#e2d38c] shadow-2xl sm:right-0">
                  <span
                    aria-hidden="true"
                    className="absolute -top-2 right-[52px] size-3.5 rotate-45 border-l border-t border-[#e2d38c] bg-[#112f23] sm:right-3"
                  />
                  <button
                    type="button"
                    aria-label="Close cart confirmation"
                    onClick={dismissCartConfirmation}
                    className="absolute right-3 top-3 flex size-8 items-center justify-center rounded hover:bg-white/10 focus-visible:outline focus-visible:outline-2"
                  >
                    <X size={17} />
                  </button>
                  <p className="pr-8 text-base font-semibold">Product added to cart</p>
                  <p className="mt-1 break-words pr-8 text-sm">{addedProduct}</p>
                  <Link
                    href="/cart"
                    onClick={dismissCartConfirmation}
                    className="mt-4 inline-flex min-h-10 items-center rounded-md bg-[#f7c343] px-5 text-xs font-semibold uppercase tracking-[0.15em] text-[#112f23] hover:bg-[#ffda74] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7c343]"
                  >
                    View cart
                  </Link>
                </div>
              )}
            </div>
            <button
              type="button"
              className="flex size-10 items-center justify-center xl:hidden"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              onClick={() => {
                setMenuOpen((open) => !open);
                setSearchOpen(false);
              }}
            >
              {menuOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
          </div>
        </div>
        {searchOpen && (
          <SearchPanel categories={categories} onClose={() => setSearchOpen(false)} />
        )}
        {menuOpen && (
          <nav
            id="mobile-navigation"
            aria-label="Mobile navigation"
            className="absolute inset-x-0 top-full max-h-[calc(100vh-95px)] overflow-y-auto border-b border-[#e4dac3] bg-[#fbf9f2] px-5 py-4 text-[#243d30] shadow-lg xl:hidden"
          >
            <p className="py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8a7540]">
              Categories
            </p>
            {categoriesError ? (
              <p role="alert" className="py-3 text-sm">
                Categories could not be loaded.
              </p>
            ) : !categories ? (
              <p role="status" className="py-3 text-sm">
                Loading categories…
              </p>
            ) : categories.length === 0 ? (
              <p className="py-3 text-sm">No categories available.</p>
            ) : (
              categories.map((item) => (
                <div key={item.id} className="border-b border-[#e9e6de]">
                  <Link
                    className="block py-3 text-sm"
                    href={categoryHref(item.slug)}
                    onClick={closeMenus}
                  >
                    {item.name}
                  </Link>
                  {item.tags.length > 0 && (
                    <details className="pb-3 text-sm">
                      <summary className="cursor-pointer text-[#667168]">
                        Shop by attributes
                      </summary>
                      {Object.entries(
                        item.tags.reduce<Record<string, NavigationCategory["tags"]>>(
                          (groups, tag) => {
                            (groups[tag.groupName] ??= []).push(tag);
                            return groups;
                          },
                          {},
                        ),
                      ).map(([group, tags]) => (
                        <div key={group} className="mt-3 pl-3">
                          <p className="text-xs font-semibold">{group}</p>
                          {tags.map((tag) => (
                            <Link
                              key={tag.id}
                              className="block py-1 text-sm"
                              href={categoryTagHref(item.slug, tag.id)}
                              onClick={closeMenus}
                            >
                              {tag.label}
                            </Link>
                          ))}
                        </div>
                      ))}
                    </details>
                  )}
                </div>
              ))
            )}
            <p className="pb-2 pt-5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8a7540]">
              More to explore
            </p>
            {existingLinks.map((item) => (
              <Link
                className="block border-b border-[#e9e6de] py-3 text-sm"
                href={item.href}
                key={item.label}
                onClick={closeMenus}
              >
                {item.label}
              </Link>
            ))}
            {referenceCollections.map((item) => (
              <Link
                className="block border-b border-[#e9e6de] py-3 text-sm"
                href={item.href}
                key={item.href}
                onClick={closeMenus}
              >
                {item.label}
              </Link>
            ))}
            <Link className="block py-3 text-sm" href="/my-account" onClick={closeMenus}>
              My account
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}
