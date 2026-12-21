"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Heart, Layers2, Share2, Truck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CatalogProduct } from "@/lib/catalog-product";
import { categoryHref } from "@/lib/category-navigation";
import { productColorImages, productColorVideos, productGalleryImages } from "@/lib/product-gallery";
import {
  needsVariantSelector,
  variantForOption,
  variantsForSelectedColor,
} from "@/lib/product-variant-options";
import { useCartConfirmationStore, useCartStore } from "@/lib/cart-store";
import { formatPrice, type Product } from "@/lib/products";
import { apiGet } from "@/lib/storefront-api";
import { canAddVariant, checkVariantStock, stockCheckErrorMessage, stockLimitMessage } from "@/lib/variant-stock";
import { apiBaseUrl } from "@/lib/api-base-url";
import { useWishlistStore } from "@/lib/wishlist-store";
import { ProductSizeChart } from "./product-size-chart";
import { RecentlyViewedProducts } from "./recently-viewed-products";
import { RelatedProductCard } from "./related-product-card";
import { ReviewRating } from "./review-rating";
import { ReviewSubmission } from "./review-submission";

type Review = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  createdAt: string;
  user: { firstName: string | null } | null;
};

function VideoThumbnail({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.error) {
      // The thumbnail can fail before React hydrates its error handler.
      setFailed(true);
      return;
    }
    const seekToFrame = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = Math.min(0.1, video.duration / 2);
      }
    };
    if (video.readyState >= 1) seekToFrame();
    else video.addEventListener("loadedmetadata", seekToFrame);
    return () => video.removeEventListener("loadedmetadata", seekToFrame);
  }, [src, failed]);

  return (
    <span aria-hidden="true" className="relative flex h-full w-full items-center justify-center bg-[#eeeae2]">
      {!failed && (
        <video
          ref={videoRef}
          src={src}
          muted
          playsInline
          preload="metadata"
          className="pointer-events-none h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
      <span className="absolute flex items-center justify-center rounded-full bg-black/60 px-2 py-1 text-xs text-white">
        ▶{failed && " Video"}
      </span>
    </span>
  );
}

function variantLabel(variant: CatalogProduct["variants"][number]) {
  const options = variant.attributeValues.map((value) => value.value);
  if (options.length && variant.name === options.join(" / ").slice(0, 180))
    return options.join(" · ");
  return [variant.name, ...options].join(" · ");
}

function ProductRichText({ html, text }: { html: string | null; text: string }) {
  return html ? (
    <div
      className="space-y-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <p className="whitespace-pre-wrap">{text}</p>
  );
}

function ProductReviews({ productId }: { productId: string }) {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    apiGet<Review[]>(
      `/reviews?productId=${encodeURIComponent(productId)}&limit=10&page=1`,
    )
      .then((data) => {
        if (active) {
          setReviews(data);
          setHasMore(data.length === 10);
        }
      })
      .catch((caught: unknown) => {
        console.error("Could not load product reviews:", caught);
        if (active) setError("Reviews could not be loaded. Please try again later.");
      });
    return () => {
      active = false;
    };
  }, [productId]);

  async function loadMore() {
    setLoading(true);
    setError("");
    try {
      const next = await apiGet<Review[]>(
        `/reviews?productId=${encodeURIComponent(productId)}&limit=10&page=${page + 1}`,
      );
      setReviews((current) => [...(current ?? []), ...next]);
      setPage((current) => current + 1);
      setHasMore(next.length === 10);
    } catch (caught) {
      console.error("Could not load more reviews:", caught);
      setError("More reviews could not be loaded. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      id="reviews"
      className="scroll-mt-24 border-t border-[#ff5b27] py-10"
      aria-labelledby="reviews-title"
    >
      <h2
        id="reviews-title"
        className="font-[var(--font-heading)] text-2xl text-[#8b6349]"
      >
        Customer Reviews
      </h2>
      <ReviewSubmission key={productId} productId={productId} />
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {error}
        </p>
      )}
      {!reviews && !error && (
        <p role="status" className="mt-4 text-sm">
          Loading reviews...
        </p>
      )}
      {reviews?.length === 0 && (
        <p className="mt-5 text-sm text-[#77776f]">
          There are no published reviews for this product yet.
        </p>
      )}
      <ul className="mt-4 divide-y divide-[#e9e6de]">
        {reviews?.map((review) => (
          <li key={review.id} className="py-4 text-sm">
            <p
              className="text-[#b3835b]"
              aria-label={`${review.rating} out of 5 stars`}
            >
              {"★".repeat(review.rating)}
              {"☆".repeat(5 - review.rating)}
            </p>
            {review.title && <h3 className="mt-2 font-semibold">{review.title}</h3>}
            {review.body && (
              <p className="mt-2 whitespace-pre-wrap text-[#66675f]">{review.body}</p>
            )}
            <p className="mt-2 text-xs text-[#818178]">
              {review.user?.firstName || "Customer"} ·{" "}
              {new Date(review.createdAt).toLocaleDateString("en-IN")}
            </p>
          </li>
        ))}
      </ul>
      {hasMore && (
        <button
          type="button"
          className="mt-4 text-sm underline"
          onClick={loadMore}
          disabled={loading}
        >
          {loading ? "Loading..." : "View more reviews"}
        </button>
      )}
    </section>
  );
}

export function CatalogProductDetails({ product }: { product: CatalogProduct }) {
  const router = useRouter();
  const [selectedImageId, setSelectedImageId] = useState("");
  const [failedVideoId, setFailedVideoId] = useState("");
  const [variantId, setVariantId] = useState(product.variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState("");
  const [checkingStock, setCheckingStock] = useState(false);
  const checkingStockRef = useRef(false);
  const [tab, setTab] = useState<"description" | "care">("description");
  const addItem = useCartStore((state) => state.addItem);
  const saved = useWishlistStore((state) => state.productIds.includes(product.slug));
  const toggleSaved = useWishlistStore((state) => state.toggle);
  const selected = product.variants.find((variant) => variant.id === variantId);
  const colorAttribute = product.attributes.find(
    (attribute) => attribute.key === "color",
  );
  const selectedColor = selected?.attributeValues.find(
    (value) => value.productAttributeId === colorAttribute?.id,
  )?.value;
  const colorVariants = variantsForSelectedColor(
    product.variants,
    colorAttribute?.id,
    selectedColor,
  );
  const images = productGalleryImages(product.images, selectedColor);
  const videos = productColorVideos(product.videos ?? [], selectedColor);
  const gallery = [
    ...images.map((image) => ({ ...image, galleryId: `image:${image.id}`, type: "image" as const })),
    ...videos.map((video) => ({ ...video, galleryId: `video:${video.id}`, type: "video" as const })),
  ];
  const selectedIndex = gallery.findIndex((item) => item.galleryId === selectedImageId);
  const imageIndex = selectedIndex < 0 ? 0 : selectedIndex;
  const category = product.categories.find(
    ({ category: item }) => item.isActive && !item.deletedAt,
  )?.category;
  const price = Number(selected?.priceOverride ?? product.price);
  const compareAt = selected?.compareAtPriceOverride ?? product.compareAtPrice;
  const comparePrice = compareAt === null ? null : Number(compareAt);
  const activeItem = gallery[imageIndex];
  const variantAttributes = product.attributes.filter(
    (attribute) =>
      attribute.isVariantOption &&
      product.variants.some((variant) =>
        variant.attributeValues.some(
          (value) => value.productAttributeId === attribute.id,
        ),
      ),
  );
  const specifications = product.attributes.filter(
    (attribute) => !attribute.isVariantOption && attribute.values.length > 0,
  );
  const showVariantSelector = needsVariantSelector(
    product.variants,
    variantAttributes.map((attribute) => attribute.id),
  );

  async function addToBag(goToCheckout: boolean) {
    if (!selected || !selected.inStock || checkingStockRef.current) return;
    checkingStockRef.current = true;
    setCheckingStock(true);
    setNotice("");
    try {
      const stock = await checkVariantStock(product.slug, selected.id, undefined);
      if (!canAddVariant(product.slug, stock, quantity)) {
        setNotice(stockLimitMessage(stock.limit));
        return;
      }
      const cartProduct: Product = {
        id: product.slug,
        name: product.name,
        category: category?.name ?? "",
        description: product.description ?? "",
        price,
        compareAtPrice: comparePrice ?? undefined,
        color: "",
        image: images[0]?.url ?? "",
        imageAlt: images[0]?.altText ?? product.name,
        rating: 0,
        reviewCount: 0,
      };
      const label = product.variants.length > 1 ? variantLabel(selected) : undefined;
      addItem(cartProduct, label, selected.id, quantity);
      if (goToCheckout) {
        useCartConfirmationStore.getState().dismiss();
        router.push("/checkout");
      } else {
        useCartConfirmationStore.getState().show(product.name);
      }
    } catch (error) {
      console.error("Could not check variant stock:", error);
      setNotice(stockCheckErrorMessage(error));
    } finally {
      checkingStockRef.current = false;
      setCheckingStock(false);
    }
  }

  async function share() {
    try {
      if (navigator.share)
        await navigator.share({ title: product.name, url: window.location.href });
      else {
        await navigator.clipboard.writeText(window.location.href);
        setNotice("Product link copied.");
      }
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      console.error("Could not share product:", caught);
      setNotice("Could not share this product. Copy the address from your browser.");
    }
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8 lg:px-12">
      <nav aria-label="Breadcrumb" className="mb-5 text-xs text-[#96734e]">
        <Link href="/">Home</Link> /{" "}
        {category && (
          <>
            <Link href={categoryHref(category.slug)}>
              {category.name}
            </Link>{" "}
            /{" "}
          </>
        )}
        {product.name}
      </nav>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-10">
        <div className="flex min-w-0 flex-col-reverse gap-3 self-start sm:flex-row">
          {gallery.length > 1 && (
            <div className="flex gap-2 overflow-auto sm:max-h-[750px] sm:w-20 sm:shrink-0 sm:flex-col">
              {gallery.map((item, index) => (
                <button
                  key={item.galleryId}
                  type="button"
                  aria-label={`View ${item.type} ${index + 1}`}
                  aria-pressed={index === imageIndex}
                  onClick={() => setSelectedImageId(item.galleryId)}
                  className={`relative h-20 w-16 shrink-0 overflow-hidden border ${index === imageIndex ? "border-[#d49a5e]" : "border-transparent"}`}
                >
                  {item.type === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element -- product images may use uploaded data URLs
                    <img
                      src={item.url}
                      alt={item.altText ?? `${product.name} image ${index + 1}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <VideoThumbnail src={`${apiBaseUrl}/products/media/videos/${encodeURIComponent(item.id)}`} />
                  )}
                </button>
              ))}
            </div>
          )}
          <div className="relative aspect-[4/5] w-full min-w-0 overflow-hidden bg-[#eeeae2] sm:self-start">
            {activeItem?.type === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={activeItem.url}
                alt={activeItem.altText ?? product.name}
                className="h-full w-full object-cover"
              />
            ) : activeItem?.type === "video" ? (
              <div className="flex h-full flex-col items-center justify-center">
                <video
                  key={activeItem.id}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label={`${product.name} video`}
                  className="h-full w-full object-contain"
                  src={`${apiBaseUrl}/products/media/videos/${encodeURIComponent(activeItem.id)}`}
                  onError={() => setFailedVideoId(activeItem.id)}
                  onCanPlay={() => setFailedVideoId("")}
                >
                  Your browser does not support video playback.
                </video>
                {failedVideoId === activeItem.id && <p role="alert" className="absolute bottom-3 bg-white p-2 text-sm text-red-700">Video could not be played.</p>}
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-[#77776f]">
                No product image available
              </div>
            )}
            <div className="absolute right-3 top-3 flex flex-col bg-white">
              <button
                type="button"
                aria-label={saved ? "Remove from wishlist" : "Add to wishlist"}
                aria-pressed={saved}
                onClick={() => toggleSaved(product.slug)}
                className="p-3 text-[#ec5362]"
              >
                <Heart size={20} className={saved ? "fill-current" : ""} />
              </button>
              <a
                href="#similar-products"
                aria-label="View similar products"
                title="View similar products"
                className="p-3 text-[#ec5362]"
              >
                <Layers2 size={19} aria-hidden="true" />
              </a>
              <button
                type="button"
                aria-label="Share product"
                onClick={share}
                className="p-3 text-[#ec5362]"
              >
                <Share2 size={19} />
              </button>
            </div>
          </div>
        </div>
        <div className="min-w-0 text-[#363b3e]">
          <h1 className="font-[var(--font-heading)] text-3xl leading-tight text-[#806044] sm:text-4xl">
            {product.name}
          </h1>
          <ReviewRating {...product.reviewSummary} />
          <p className="mt-3 text-xs">
            Product code: {selected?.sku ?? "Select an option to see its code"}
          </p>
          {product.shortDescription && (
            <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[#66675f]">
              {product.shortDescription}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-baseline gap-3">
            <span className="text-xl">{formatPrice(price)}</span>
            {comparePrice !== null && comparePrice > price && (
              <>
                <span className="text-sm text-[#96958c] line-through">
                  {formatPrice(comparePrice)}
                </span>
                <span className="text-xs text-[#a97950]">
                  Save {Math.round(((comparePrice - price) / comparePrice) * 100)}%
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-xs text-[#818178]">Inclusive of all taxes</p>
          <p className="mt-4 text-sm text-[#617b56]">
            {selected
              ? selected.inStock
                ? "In stock"
                : "Out of stock"
              : product.variants.some((variant) => variant.inStock)
                ? "Select an option"
                : "Out of stock"}
          </p>
          {variantAttributes.map((attribute) => {
            const optionVariants =
              attribute.key === "size" ? colorVariants : product.variants;
            const values = [
              ...new Set(
                optionVariants.flatMap((variant) =>
                  variant.attributeValues
                    .filter((value) => value.productAttributeId === attribute.id)
                    .map((value) => value.value),
                ),
              ),
            ];
            const currentValue = selected?.attributeValues.find(
              (value) => value.productAttributeId === attribute.id,
            )?.value;
            return (
              <div
                key={attribute.id}
                className="mt-5 flex items-start justify-between gap-4"
              >
                <fieldset className="min-w-0 flex-1">
                  <legend className="text-sm">Select {attribute.name}:</legend>
                  {attribute.key === "size" && selectedColor && !values.length && (
                    <p className="mt-2 text-sm text-[#77776f]">
                      No sizes are assigned to this color.
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-x-2 gap-y-4">
                    {values.map((value) => {
                      const optionVariant = variantForOption(
                        optionVariants, selected, attribute.id, value,
                      );
                      const colorImage =
                        attribute.key === "color"
                          ? productColorImages(product.images, value)[0]
                          : undefined;
                      return (
                        <button
                          key={value}
                          type="button"
                          disabled={checkingStock}
                          aria-pressed={currentValue === value}
                          onClick={() => {
                            setNotice("");
                            if (optionVariant) setVariantId(optionVariant.id);
                          }}
                          className={`relative min-h-10 border text-sm ${colorImage ? "flex w-20 flex-col items-center gap-1 p-1" : "px-4"} ${currentValue === value ? "border-[#ff5b27] text-[#ff5b27]" : "border-[#dedbd2]"}`}
                        >
                          {colorImage && (
                            // eslint-disable-next-line @next/next/no-img-element -- product images may be uploaded data URLs
                            <img
                              src={colorImage.url}
                              alt=""
                              className="aspect-[4/5] w-full object-cover"
                            />
                          )}
                          <span className={colorImage ? "sr-only" : "max-w-full break-words"}>{value}</span>
                          {attribute.key === "size" && optionVariant?.lowStockQuantity != null && (
                            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-sm bg-[#ff8c52] px-1.5 py-0.5 text-[10px] leading-none text-white">
                              {optionVariant.lowStockQuantity} left
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                {attribute.key === "size" && (
                  <ProductSizeChart
                    categories={product.categories.map(({ category }) => category)}
                  />
                )}
              </div>
            );
          })}
          {!variantAttributes.some((attribute) => /colou?r/i.test(attribute.name)) && (
            <p className="mt-5 text-sm text-[#77776f]">
              Color information is not available for this product.
            </p>
          )}
          {!variantAttributes.some((attribute) => attribute.key === "size") && (
            <div className="mt-2 flex items-start justify-between gap-4">
              {!variantAttributes.some((attribute) => /size/i.test(attribute.name)) && (
                <p className="text-sm text-[#77776f]">
                  Size information is not available for this product.
                </p>
              )}
              <ProductSizeChart
                categories={product.categories.map(({ category }) => category)}
              />
            </div>
          )}
          {showVariantSelector && (
            <label className="mt-5 block text-sm">
              Variant
              <select
                className="mt-2 block min-h-10 max-w-full border border-[#dedbd2] bg-white px-3 text-sm"
                value={variantId}
                disabled={checkingStock}
                onChange={(event) => { setNotice(""); setVariantId(event.target.value); }}
              >
                <option value="">Choose a variant</option>
                {product.variants.map((variant) => (
                  <option key={variant.id} value={variant.id}>
                    {variantLabel(variant)}
                    {variant.inStock ? "" : " (Out of stock)"}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="mt-5 block text-sm">
            Quantity{" "}
            <input
              type="number"
              min={1}
              max={100}
              disabled={checkingStock}
              value={quantity}
              onChange={(event) => {
                const value = Number(event.target.value);
                setNotice(value > 100 ? stockLimitMessage(100) : "");
                setQuantity(
                  Number.isInteger(value) ? Math.min(100, Math.max(1, value)) : 1,
                );
              }}
              className="ml-3 w-20 border border-[#dedbd2] p-2"
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!selected?.inStock || checkingStock}
              onClick={() => void addToBag(false)}
              className="min-h-12 flex-1 border border-[#ff5b27] px-5 text-xs font-semibold uppercase text-[#ff5b27] disabled:opacity-40"
            >
              Add to cart
            </button>
            <button
              type="button"
              disabled={!selected?.inStock || checkingStock}
              onClick={() => void addToBag(true)}
              className="min-h-12 flex-1 bg-[#ff5b27] px-5 text-xs font-semibold uppercase text-white disabled:opacity-40"
            >
              Buy now
            </button>
          </div>
          <p className="mt-2 text-xs text-[#77776f]">
            Buy now takes all items in your bag to checkout.
          </p>
          {notice && (
            <p role="status" className="mt-2 text-sm">
              {notice}
            </p>
          )}
          <section className="mt-8">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              Delivery options <Truck size={18} />
            </h2>
            <p className="mt-3 text-sm text-[#77776f]">
              Pincode checks, delivery estimates and pay on delivery are not available
              yet.
            </p>
          </section>
          <details className="mt-7 border-y border-[#e9e6de] py-4" open>
            <summary className="cursor-pointer text-xs font-semibold uppercase text-[#ff5b27]">
              Specifications
            </summary>
            {specifications.length || product.specifications.length ? (
              <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
                {product.specifications.map((specification, index) => (
                  <div key={`specification-${index}`}>
                    <dt className="font-medium">{specification.name}</dt>
                    <dd>{specification.value}</dd>
                  </div>
                ))}
                {specifications.map((attribute) => (
                  <div key={attribute.id}>
                    <dt className="font-medium">{attribute.name}</dt>
                    <dd>
                      {[...new Set(attribute.values.map((value) => value.value))].join(
                        ", ",
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-3 text-sm text-[#77776f]">
                Specifications are not available yet.
              </p>
            )}
          </details>
          <details className="border-b border-[#e9e6de] py-4">
            <summary className="cursor-pointer text-xs font-semibold uppercase text-[#ff5b27]">
              Delivery &amp; returns
            </summary>
            {product.deliveryReturnsHtml ? (
              <div
                className="mt-3 overflow-x-auto text-sm leading-6 text-[#66675f] [&_a]:underline [&_h2]:mt-4 [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_table]:w-full [&_table]:min-w-96 [&_table]:border-collapse [&_td]:border-b [&_td]:border-[#dedbd2] [&_td]:px-2 [&_td]:py-2 [&_th]:border-b [&_th]:border-[#77776f] [&_th]:px-2 [&_th]:py-2 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5"
                dangerouslySetInnerHTML={{ __html: product.deliveryReturnsHtml }}
              />
            ) : (
              <p className="mt-3 text-sm text-[#77776f]">
                Delivery and return details are not available yet.
              </p>
            )}
          </details>
          <div className="mt-5 border border-[#dedbd2] p-4 text-sm">
            <h2 className="font-semibold">Have a question? We are here to help!</h2>
            <p className="mt-2 text-[#77776f]">
              Chat and appointment booking are not available yet.
            </p>
            <Link className="mt-2 inline-block underline" href="/contact">
              Contact us
            </Link>
          </div>
        </div>
      </div>
      <section className="mt-10 border-t border-[#ff5b27]">
        <div
          className="flex border-b border-[#ff5b27]"
          role="tablist"
          aria-label="Product information"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "description"}
            onClick={() => setTab("description")}
            className={`px-5 py-3 text-xs font-semibold uppercase ${tab === "description" ? "bg-[#ff5b27] text-white" : ""}`}
          >
            Description
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "care"}
            onClick={() => setTab("care")}
            className={`px-5 py-3 text-xs font-semibold uppercase ${tab === "care" ? "bg-[#ff5b27] text-white" : ""}`}
          >
            Material &amp; care
          </button>
        </div>
        <div role="tabpanel" className="min-h-32 py-8 text-sm text-[#66675f]">
          {tab === "description" ? (
            product.description ? (
              <ProductRichText
                html={product.descriptionHtml}
                text={product.description}
              />
            ) : (
              "No description is available yet."
            )
          ) : product.material || product.careInstructions ? (
            <div className="space-y-4">
              {product.material && (
                <div>
                  <h3 className="font-semibold">Material</h3>
                  <ProductRichText
                    html={product.materialHtml}
                    text={product.material}
                  />
                </div>
              )}
              {product.careInstructions && (
                <div>
                  <h3 className="font-semibold">Care instructions</h3>
                  <ProductRichText
                    html={product.careInstructionsHtml}
                    text={product.careInstructions}
                  />
                </div>
              )}
            </div>
          ) : (
            "Material and care information is not available yet."
          )}
        </div>
      </section>
      <ProductReviews productId={product.id} />
      <section
        id="similar-products"
        className="scroll-mt-24 border-t border-[#e9e6de] py-10"
        aria-labelledby="similar-products-title"
      >
        <h2
          id="similar-products-title"
          className="font-[var(--font-heading)] text-2xl text-[#8b6349]"
        >
          Similar products
        </h2>
        {product.similarProducts.length > 0 ? (
          <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {product.similarProducts.map(({ similarProduct: item }) => (
              <li key={item.id}><RelatedProductCard item={item} /></li>
            ))}
          </ul>
        ) : (
          <p className="mt-5 text-sm text-[#77776f]">No similar products are available yet.</p>
        )}
      </section>
      <RecentlyViewedProducts productId={product.id} />
    </div>
  );
}
