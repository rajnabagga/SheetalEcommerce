"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/admin/icon";
import {
  ProductForm,
  type CategoryOption,
  type EditableVariant,
  type ProductEditorData,
  type ProductVideo,
  type SimilarProductOption,
  type Specification,
} from "@/components/admin/product-form";
import { ProductClassification } from "@/components/admin/product-classification";
import { ProductOrderDialog } from "@/components/admin/product-order-dialog";
import { filterProductRecords, moveItemById, prepareProductOrderMove, productThumbnail, updateSelectedIds } from "@/lib/admin-operations";
import {
  deleteAuthData,
  getAuthData,
  patchAuthData,
  postAuthData,
  putAuthData,
} from "@/lib/auth-client";
import {
  DataTable,
  IconButton,
  PageHeading,
  Pagination,
  StatusPill,
  ConfirmDialog,
  Modal,
} from "@/components/admin/ui";
import type { ProductRecord } from "@/lib/admin-data";

const pageSize = 5;

type ApiProduct = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  shortDescription: string | null;
  material: string | null;
  careInstructions: string | null;
  descriptionHtml: string | null;
  materialHtml: string | null;
  careInstructionsHtml: string | null;
  deliveryReturnsHtml: string | null;
  tags: string[];
  specifications: Specification[];
  similarProducts: { similarProductId: string }[];
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
  price: string;
  compareAtPrice: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seoKeywords: string | null;
  canonicalUrl: string | null;
  productSchemaEnabled: boolean;
  isTrending: boolean;
  isNewArrival: boolean;
  isCollection: boolean;
  lowStockThreshold: number | null;
  effectiveLowStockThreshold: number;
  brand: { name: string } | null;
  categories: { category: { id: string; name: string } }[];
  categoryTags: { tagId: string }[];
  images: { id: string; url: string; altText: string | null; color: string | null; isPrimary: boolean }[];
  videos: ProductVideo[];
  variants: EditableVariant[];
};

type ProductSummary = {
  total: number;
  active: number;
  draft: number;
  lowStock: number;
};

const statusLabels = {
  ACTIVE: "Active",
  DRAFT: "Draft",
  ARCHIVED: "Archived",
} as const;

function toRecord(product: ApiProduct): ProductRecord {
  return {
    id: product.id,
    name: product.name,
    sku: product.variants[0]?.sku ?? product.slug,
    category: product.categories[0]?.category.name ?? "Uncategorised",
    brand: product.brand?.name ?? "—",
    price: Number(product.price),
    compareAt: Number(product.compareAtPrice ?? 0),
    stock: product.variants
      .filter((variant) => variant.isActive)
      .reduce(
        (sum, variant) =>
          sum +
          variant.inventory.reduce(
            (inner, row) =>
              inner +
              (row.location.isActive
                ? Math.max(0, row.quantityOnHand - row.quantityReserved)
                : 0),
            0,
          ),
        0,
      ),
    status: statusLabels[product.status],
    imageTone: "bg-[#edf0e9] text-[#62745d]",
    imageCount: product.images.length,
    variants: product.variants.map((variant) => variant.name),
    metaTitle: product.seoTitle ?? "",
    metaDescription: product.seoDescription ?? "",
    isTrending: product.isTrending,
    isNewArrival: product.isNewArrival,
    isCollection: product.isCollection,
  };
}

const toSlug = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function ProductThumbnail({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="flex size-10 items-center justify-center overflow-hidden rounded-lg bg-[#f3f5f7] text-[#98a2b3]">
      {url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- product images may use admin-provided URLs
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : <span aria-label={failed ? "Product image unavailable" : "No product image"} title={failed ? "Product image unavailable" : "No product image"}><Icon name="products" size={18} /></span>}
    </span>
  );
}

export function ProductManagement() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [ordering, setOrdering] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{ fromId: string; toId: string; base: ProductRecord[] } | null>(null);
  const orderInFlight = useRef(false);
  const [summary, setSummary] = useState<ProductSummary | null>(null);
  const [summaryError, setSummaryError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All products");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [page, setPage] = useState(1);
  const [formProduct, setFormProduct] = useState<ProductRecord | null | undefined>();
  const [deleteProduct, setDeleteProduct] = useState<ProductRecord | null>(null);
  const [viewProduct, setViewProduct] = useState<ProductRecord | null>(null);
  const [notice, setNotice] = useState("");
  const [pendingFlags, setPendingFlags] = useState<string[]>([]);
  const [classifications, setClassifications] = useState<
    Record<string, { categoryIds: string[]; tagIds: string[] }>
  >({});
  const [classifying, setClassifying] = useState<ProductRecord | null>(null);
  const [productVariants, setProductVariants] = useState<
    Record<string, EditableVariant[]>
  >({});
  const [productImages, setProductImages] = useState<
    Record<string, ApiProduct["images"]>
  >({});
  const [productVideos, setProductVideos] = useState<Record<string, ProductVideo[]>>({});
  const [productDetails, setProductDetails] = useState<
    Record<
      string,
      {
        lowStockThreshold: number | null;
        effectiveLowStockThreshold: number;
        description: string | null;
        shortDescription: string | null;
        material: string | null;
        careInstructions: string | null;
        descriptionHtml: string | null;
        materialHtml: string | null;
        careInstructionsHtml: string | null;
        deliveryReturnsHtml: string | null;
        seoKeywords: string | null;
        canonicalUrl: string | null;
        productSchemaEnabled: boolean;
        tags: string[];
        specifications: Specification[];
        similarProductIds: string[];
      }
    >
  >({});
  const [categories, setCategories] = useState<CategoryOption[] | null>(null);
  const [categoriesError, setCategoriesError] = useState("");
  const [similarOptions, setSimilarOptions] = useState<SimilarProductOption[] | null>(
    null,
  );
  const [similarOptionsError, setSimilarOptionsError] = useState("");

  const loadSimilarOptions = useCallback(async () => {
    setSimilarOptionsError("");
    try {
      setSimilarOptions(
        await getAuthData<SimilarProductOption[]>("/products/manage/options"),
      );
    } catch (caught) {
      setSimilarOptions(null);
      setSimilarOptionsError(
        caught instanceof Error ? caught.message : "Could not load products.",
      );
    }
  }, []);

  const loadCategories = useCallback(async () => {
    setCategoriesError("");
    setCategories(null);
    try {
      setCategories(await getAuthData<CategoryOption[]>("/categories/manage"));
    } catch (caught) {
      setCategories(null);
      setCategoriesError(
        caught instanceof Error ? caught.message : "Could not load categories.",
      );
    }
  }, []);

  const loadSummary = useCallback(async () => {
    setSummary(null);
    setSummaryError("");
    try {
      setSummary(await getAuthData<ProductSummary>("/products/manage/summary"));
    } catch (caught) {
      setSummaryError(
        caught instanceof Error ? caught.message : "Could not load product counts.",
      );
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await getAuthData<ApiProduct[]>("/products/manage");
      setProducts(data.map(toRecord));
      const availableIds = new Set(data.map((product) => product.id));
      setSelectedIds((current) => new Set([...current].filter((id) => availableIds.has(id))));
      setProductVariants(
        Object.fromEntries(data.map((product) => [product.id, product.variants])),
      );
      setProductImages(
        Object.fromEntries(data.map((product) => [product.id, product.images])),
      );
      setProductVideos(
        Object.fromEntries(data.map((product) => [product.id, product.videos])),
      );
      setProductDetails(
        Object.fromEntries(
          data.map((product) => [
            product.id,
            {
              lowStockThreshold: product.lowStockThreshold,
              effectiveLowStockThreshold: product.effectiveLowStockThreshold,
              description: product.description,
              shortDescription: product.shortDescription,
              material: product.material,
              careInstructions: product.careInstructions,
              descriptionHtml: product.descriptionHtml,
              materialHtml: product.materialHtml,
              careInstructionsHtml: product.careInstructionsHtml,
              deliveryReturnsHtml: product.deliveryReturnsHtml,
              seoKeywords: product.seoKeywords,
              canonicalUrl: product.canonicalUrl,
              productSchemaEnabled: product.productSchemaEnabled,
              tags: product.tags,
              specifications: product.specifications,
              similarProductIds: product.similarProducts.map(
                (item) => item.similarProductId,
              ),
            },
          ]),
        ),
      );
      setClassifications(
        Object.fromEntries(
          data.map((product) => [
            product.id,
            {
              categoryIds: product.categories.map(({ category }) => category.id),
              tagIds: product.categoryTags.map(({ tagId }) => tagId),
            },
          ]),
        ),
      );
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "Could not load products.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load();
    void loadSummary();
    void loadCategories();
    void loadSimilarOptions();
  }, [load, loadSummary, loadCategories, loadSimilarOptions]);

  const filteredProducts = useMemo(
    () =>
      filterProductRecords(products, {
        search,
        status: statusFilter,
        category: "All categories",
      }).filter(
        (product) =>
          categoryFilter === "All categories" ||
          classifications[product.id]?.categoryIds.includes(categoryFilter),
      ),
    [products, search, statusFilter, categoryFilter, classifications],
  );

  const pagedProducts = filteredProducts.slice((page - 1) * pageSize, page * pageSize);
  const selectedOnPage = pagedProducts.filter((product) => selectedIds.has(product.id)).length;
  const displayedProducts = pendingMove?.base === products
    ? moveItemById(pagedProducts, pendingMove.fromId, pendingMove.toId)
    : pagedProducts;
  const displayedOrder = pendingMove?.base === products
    ? moveItemById(products, pendingMove.fromId, pendingMove.toId)
    : products;

  async function reorderProduct(fromId: string, toId: string) {
    if (loading || orderInFlight.current || fromId === toId) return;
    orderInFlight.current = true;
    setSavingOrder(true);
    setPendingMove({ fromId, toId, base: products });
    setNotice("");
    setOrderError("");
    try {
      const current = await getAuthData<{ id: string; sortOrder: number | null }[]>("/products/manage/order");
      const payload = prepareProductOrderMove(current, products, fromId, toId);
      await putAuthData("/products/manage/order", payload);
      setNotice("Product order saved.");
      await load();
    } catch (caught) {
      setOrderError(caught instanceof Error ? caught.message : "Could not save product order.");
    } finally {
      orderInFlight.current = false;
      setSavingOrder(false);
      setPendingMove(null);
    }
  }

  async function toggleFlag(
    product: ProductRecord,
    flag: "isTrending" | "isNewArrival" | "isCollection",
    label: string,
  ) {
    const next = !product[flag];
    const pendingKey = `${product.id}:${flag}`;
    setPendingFlags((current) => [...current, pendingKey]);
    setProducts((current) =>
      current.map((item) =>
        item.id === product.id ? { ...item, [flag]: next } : item,
      ),
    );
    try {
      await patchAuthData(`/products/${product.id}`, { [flag]: next });
      setNotice(
        next
          ? `${product.name} will show in ${label}.`
          : `${product.name} removed from ${label}.`,
      );
    } catch (caught) {
      setProducts((current) =>
        current.map((item) =>
          item.id === product.id ? { ...item, [flag]: !next } : item,
        ),
      );
      setNotice(caught instanceof Error ? caught.message : "Could not update product.");
    } finally {
      setPendingFlags((current) => current.filter((key) => key !== pendingKey));
    }
  }

  async function saveProduct(
    product: ProductRecord,
    categoryIds: string[],
    editor: ProductEditorData,
  ) {
    const isNew = !products.some((item) => item.id === product.id);
    const payload = {
      name: product.name,
      price: product.price,
      compareAtPrice: product.compareAt > 0 ? product.compareAt : null,
      status: product.status.toUpperCase(),
      seoTitle: product.metaTitle || null,
      seoDescription: product.metaDescription || null,
      seoKeywords: editor.seoKeywords,
      canonicalUrl: editor.canonicalUrl,
      productSchemaEnabled: editor.productSchemaEnabled,
      ...(editor.ogImage !== undefined ? { ogImage: editor.ogImage } : {}),
      description: editor.description,
      shortDescription: editor.shortDescription,
      material: editor.material,
      careInstructions: editor.careInstructions,
      descriptionHtml: editor.descriptionHtml,
      materialHtml: editor.materialHtml,
      careInstructionsHtml: editor.careInstructionsHtml,
      tags: editor.tags,
      lowStockThreshold: editor.lowStockThreshold,
    };
    if (isNew) {
      const body = {
        ...payload,
        specifications: editor.specifications,
        deliveryReturnsHtml: editor.deliveryReturnsHtml,
        categoryIds,
        ...(editor.categoryTagIds.length
          ? { categoryTagIds: editor.categoryTagIds }
          : {}),
        ...(editor.similarProductIds.length
          ? { similarProductIds: editor.similarProductIds }
          : {}),
        variants: editor.variants,
        images: editor.images,
        videos: editor.videos,
        ...(editor.stockChanges.length ? { stockChanges: editor.stockChanges } : {}),
        slug: toSlug(product.sku || product.name),
      };
      if (editor.videos.length && new TextEncoder().encode(JSON.stringify(body)).length > 13 * 1024 * 1024) {
        throw new Error("The combined upload is too large. Save fewer images or videos at a time.");
      }
      await postAuthData("/products", body);
    } else {
      const currentCategoryIds = classifications[product.id]?.categoryIds ?? [];
      const categoriesChanged =
        currentCategoryIds.length !== categoryIds.length ||
        categoryIds.some((id) => !currentCategoryIds.includes(id));
      const currentSimilar = productDetails[product.id].similarProductIds;
      const currentSpecifications = productDetails[product.id].specifications;
      const specificationsChanged =
        currentSpecifications.length !== editor.specifications.length ||
        currentSpecifications.some(
          (item, index) =>
            item.name !== editor.specifications[index]?.name ||
            item.value !== editor.specifications[index]?.value,
        );
      const currentTagIds = classifications[product.id]?.tagIds ?? [];
      const tagsChanged =
        currentTagIds.length !== editor.categoryTagIds.length ||
        editor.categoryTagIds.some((id) => !currentTagIds.includes(id));
      const similarChanged =
        currentSimilar.length !== editor.similarProductIds.length ||
        currentSimilar.some((id, index) => id !== editor.similarProductIds[index]);
      const body = {
        ...payload,
        ...(productDetails[product.id].deliveryReturnsHtml !==
        editor.deliveryReturnsHtml
          ? { deliveryReturnsHtml: editor.deliveryReturnsHtml }
          : {}),
        ...(specificationsChanged ? { specifications: editor.specifications } : {}),
        ...(categoriesChanged ? { categoryIds } : {}),
        ...(tagsChanged ? { categoryTagIds: editor.categoryTagIds } : {}),
        ...(similarChanged ? { similarProductIds: editor.similarProductIds } : {}),
        ...(editor.variants.length ? { variants: editor.variants } : {}),
        ...(editor.images.length ? { appendImages: editor.images } : {}),
        ...(editor.videos.length ? { videos: editor.videos } : {}),
        ...(editor.removeVideoIds.length ? { removeVideoIds: editor.removeVideoIds } : {}),
        ...(editor.imageColorRenames.length
          ? { imageColorRenames: editor.imageColorRenames }
          : {}),
        ...(editor.stockChanges.length ? { stockChanges: editor.stockChanges } : {}),
      };
      if (editor.videos.length && new TextEncoder().encode(JSON.stringify(body)).length > 13 * 1024 * 1024) {
        throw new Error("The combined upload is too large. Save fewer images or videos at a time.");
      }
      await patchAuthData(`/products/${product.id}`, body);
    }
    setFormProduct(undefined);
    setPage(1);
    setNotice(`${product.name} saved.`);
    await Promise.all([load(), loadSummary(), loadSimilarOptions()]);
  }

  async function removeProduct() {
    if (!deleteProduct) return;
    const target = deleteProduct;
    setDeleteProduct(null);
    try {
      await deleteAuthData(`/products/${target.id}`);
      setNotice(`${target.name} deleted.`);
      await Promise.all([load(), loadSummary(), loadSimilarOptions()]);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "Could not delete product.");
    }
  }

  return (
    <div>
      <PageHeading
        eyebrow="Catalog"
        title="Products"
        description="A clear view of your catalog, stock, and product details."
      >
        <button type="button" disabled={savingOrder} onClick={() => setOrdering(true)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#e3e7ed] bg-white px-3.5 text-xs font-medium text-[#475467] shadow-sm hover:bg-[#f8f9fb] disabled:opacity-40">
          Reorder products
        </button>
        <button
          type="button"
          onClick={() => setNotice("Product export is a UI preview.")}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#e3e7ed] bg-white px-3.5 text-xs font-medium text-[#475467] shadow-sm transition-colors hover:bg-[#f8f9fb]"
        >
          <Icon name="download" size={15} />
          Export
        </button>
        <button
          type="button"
          onClick={() => {
            void loadCategories();
            setFormProduct(null);
          }}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2c4937] px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#233b2d]"
        >
          <Icon name="plus" size={15} />
          Add product
        </button>
      </PageHeading>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[
          {
            label: "Active products",
            value: summary?.active,
            detail: "Across all categories",
            tone: "text-[#3e7e56]",
          },
          {
            label: "Draft products",
            value: summary?.draft,
            detail: "Not visible to customers",
            tone: "text-[#a27740]",
          },
          {
            label: "Low stock",
            value: summary?.lowStock,
            detail: "Active products at or below their product threshold",
            tone: "text-[#b45e4c]",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="flex items-center justify-between rounded-xl border border-[#e8ebf0] bg-white px-4 py-3.5"
          >
            <div>
              <p className="text-[11px] text-[#8792a2]">{stat.label}</p>
              <p className="mt-1 text-xl font-semibold tracking-[-0.04em] text-[#283548]">
                {stat.value ?? "—"}
              </p>
            </div>
            <span className={`text-[10px] font-medium ${stat.tone}`}>
              {stat.detail}
            </span>
          </div>
        ))}
      </div>
      {summaryError && (
        <p role="alert" className="mb-5 text-xs text-rose-700">
          Product counts could not be loaded: {summaryError}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void loadSummary()}
          >
            Retry
          </button>
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
        <div className="flex flex-col gap-3 border-b border-[#edf0f4] p-4 sm:p-5">
          <div className="flex flex-wrap gap-1">
            {["All products", "Active", "Draft", "Archived"].map((status) => (
              <button
                type="button"
                key={status}
                aria-pressed={statusFilter === status}
                onClick={() => {
                  setStatusFilter(status);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-2 text-[11px] font-medium transition-colors ${
                  statusFilter === status
                    ? "bg-[#edf3ef] text-[#345b41]"
                    : "text-[#778296] hover:bg-[#f5f7f8] hover:text-[#475467]"
                }`}
              >
                {status}
                {status === "All products" && (
                  <span className="ml-1.5 text-[10px] text-[#93a093]">
                    {summary?.total ?? "—"}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search products</span>
              <Icon
                name="search"
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]"
              />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search products, SKU, brand..."
                className="h-10 w-full rounded-lg border border-[#e3e7ed] bg-white pl-9 pr-3 text-xs outline-none transition focus:border-[#95ad9b] focus:ring-3 focus:ring-[#e8f0ea]"
              />
            </label>
            <label className="relative">
              <span className="sr-only">Filter by category</span>
              <select
                value={categoryFilter}
                onChange={(event) => {
                  setCategoryFilter(event.target.value);
                  setPage(1);
                }}
                className="h-10 w-full appearance-none rounded-lg border border-[#e3e7ed] bg-white px-3 pr-9 text-xs text-[#596579] outline-none focus:border-[#95ad9b] sm:w-44"
              >
                <option>All categories</option>
                {categories?.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                    {!category.isActive && " (inactive)"}
                  </option>
                ))}
              </select>
              <Icon
                name="filter"
                size={14}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#8893a3]"
              />
            </label>
          </div>
          {categoriesError && (
            <p role="alert" className="text-xs text-rose-700">
              {categoriesError}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => void loadCategories()}
              >
                Retry
              </button>
            </p>
          )}
          {summary && !loading && summary.total > products.length && (
            <p className="text-xs text-[#a27740]">
              Showing the first {products.length} products in display order; the counts include the full
              catalog.
            </p>
          )}
          <p className="text-xs text-[#778296]">
            Drag a product handle to reorder the rows. Changes save automatically and apply to Featured storefront listings.
            {" "}Filtered moves affect the full catalog. Use Reorder products to move to any position or use keyboard controls.
          </p>
          {selectedIds.size > 0 && (
            <p role="status" className="text-xs text-[#526783]">
              {selectedIds.size} {selectedIds.size === 1 ? "product" : "products"} selected.{" "}
              <button type="button" className="underline" onClick={() => setSelectedIds(new Set())}>Clear selection</button>
            </p>
          )}
          {savingOrder && <p role="status" className="text-xs text-[#345b41]">Saving product order…</p>}
          {orderError && (
            <p role="alert" className="text-xs text-rose-700">
              {orderError}{" "}
              <button type="button" className="underline" disabled={savingOrder} onClick={() => {
                setOrderError("");
                setLoading(true);
                void load();
              }}>Refresh products</button>
            </p>
          )}
        </div>

        <DataTable>
          <thead>
            <tr className="bg-[#fafbfc] text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8792a2]">
              <th className="w-10 px-4 py-3">
                <input
                  aria-label="Select all products on this page"
                  type="checkbox"
                  checked={pagedProducts.length > 0 && selectedOnPage === pagedProducts.length}
                  ref={(element) => { if (element) element.indeterminate = selectedOnPage > 0 && selectedOnPage < pagedProducts.length; }}
                  disabled={loading || pagedProducts.length === 0}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelectedIds((current) => updateSelectedIds(current, pagedProducts.map((product) => product.id), checked));
                  }}
                  className="accent-[#416b50]"
                />
              </th>
              <th className="px-2 py-3 font-semibold">Order</th>
              <th className="px-2 py-3 font-semibold">Image</th>
              <th className="px-2 py-3 font-semibold">Product</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Inventory</th>
              <th className="px-4 py-3 font-semibold">Category</th>
              <th className="px-4 py-3 font-semibold">Price</th>
              <th className="px-4 py-3 font-semibold">Trending</th>
              <th className="px-4 py-3 font-semibold">New arrival</th>
              <th className="px-4 py-3 font-semibold">Collection</th>
              <th className="px-5 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {displayedProducts.map((product) => {
              const isDropTarget = overId === product.id && dragId !== product.id;
              const insertAfter = pagedProducts.findIndex((item) => item.id === dragId) <
                pagedProducts.findIndex((item) => item.id === product.id);
              const image = productThumbnail(productImages[product.id] ?? []);
              return (
              <tr
                key={product.id}
                onDragOver={(event) => {
                  if (dragId && !savingOrder) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setOverId(product.id);
                  }
                }}
                onDrop={(event) => {
                  if (!dragId || savingOrder) return;
                  event.preventDefault();
                  void reorderProduct(dragId, product.id);
                  setDragId(null);
                  setOverId(null);
                }}
                className={`border-t border-[#f0f2f5] transition-colors hover:bg-[#fcfcfd] ${dragId === product.id ? "bg-[#edf3ef] opacity-40" : ""} ${isDropTarget ? `bg-[#eaf4ed] hover:bg-[#eaf4ed] ${insertAfter ? "shadow-[inset_0_-3px_0_#345b41]" : "shadow-[inset_0_3px_0_#345b41]"}` : ""}`}
              >
                <td className="px-4 py-3.5">
                  <input
                    aria-label={`Select ${product.name}`}
                    type="checkbox"
                    checked={selectedIds.has(product.id)}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelectedIds((current) => updateSelectedIds(current, [product.id], checked));
                    }}
                    className="accent-[#416b50]"
                  />
                </td>
                <td className="px-2 py-3.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      draggable={!loading && !savingOrder}
                      disabled={loading || savingOrder}
                      aria-label={`Drag to reorder ${product.name}`}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", product.id);
                        const row = event.currentTarget.closest("tr");
                        if (row) {
                          const bounds = row.getBoundingClientRect();
                          event.dataTransfer.setDragImage(row, event.clientX - bounds.left, event.clientY - bounds.top);
                        }
                        setDragId(product.id);
                      }}
                      onDragEnd={() => { setDragId(null); setOverId(null); }}
                      className="cursor-grab rounded-md border border-[#dce6de] bg-[#f3f7f4] px-2 py-1 text-lg leading-none text-[#345b41] hover:bg-[#e5efe7] active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"
                    >⋮⋮</button>
                    <span className="text-xs text-[#98a2b3]">{displayedOrder.findIndex((item) => item.id === product.id) + 1}</span>
                  </div>
                </td>
                <td className="px-2 py-3.5">
                  <ProductThumbnail key={image?.url ?? "empty"} url={image?.url} />
                </td>
                <td className="px-2 py-3.5">
                  <div className="flex min-w-[220px] items-center gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-[#344054]">
                        {product.name}
                      </span>
                      <span className="mt-1 block text-[10px] text-[#98a2b3]">
                        {product.sku} · {product.imageCount} images
                      </span>
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3.5">
                  <StatusPill status={product.status} />
                </td>
                <td className="px-4 py-3.5">
                  <span
                    className={`text-xs font-medium ${
                      product.stock === 0
                        ? "text-rose-600"
                        : product.stock <= productDetails[product.id].effectiveLowStockThreshold
                          ? "text-amber-700"
                          : "text-[#475467]"
                    }`}
                  >
                    {product.stock} in stock
                  </span>
                  <span className="mt-1 block text-[10px] text-[#98a2b3]">
                    {product.variants.length} variants
                  </span>
                </td>
                <td className="px-4 py-3.5">
                  <span className="block text-xs text-[#475467]">
                    {product.category}
                  </span>
                  <span className="mt-1 block text-[10px] text-[#98a2b3]">
                    {product.brand}
                  </span>
                </td>
                <td className="px-4 py-3.5">
                  <span className="text-xs font-semibold text-[#344054]">
                    ₹{product.price.toLocaleString("en-IN")}
                  </span>
                  {product.compareAt > product.price && (
                    <span className="ml-1.5 text-[10px] text-[#98a2b3] line-through">
                      ₹{product.compareAt.toLocaleString("en-IN")}
                    </span>
                  )}
                </td>
                {(
                  [
                    ["isTrending", "Trending This Week"],
                    ["isNewArrival", "New Arrivals"],
                    ["isCollection", "Collections"],
                  ] as const
                ).map(([flag, label]) => (
                  <td key={flag} className="px-4 py-3.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(product[flag])}
                      aria-label={`Show ${product.name} in ${label}`}
                      disabled={pendingFlags.includes(`${product.id}:${flag}`)}
                      onClick={() => void toggleFlag(product, flag, label)}
                      className={`relative h-6 w-11 rounded-full transition-colors disabled:cursor-wait disabled:opacity-60 ${
                        product[flag] ? "bg-[#2c4937]" : "bg-[#d0d5dd]"
                      }`}
                    >
                      <span
                        className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${
                          product[flag] ? "translate-x-5" : ""
                        }`}
                      />
                    </button>
                  </td>
                ))}
                <td className="px-5 py-3.5">
                  <div className="flex justify-end gap-1">
                    <IconButton
                      label={`View ${product.name}`}
                      onClick={() => setViewProduct(product)}
                      className="size-8 border-transparent"
                    >
                      <Icon name="eye" size={15} />
                    </IconButton>
                    <IconButton
                      label={`Edit ${product.name}`}
                      onClick={() => {
                        void loadCategories();
                        setFormProduct(product);
                      }}
                      className="size-8 border-transparent"
                    >
                      <Icon name="edit" size={15} />
                    </IconButton>
                    <IconButton
                      label={`Categories and attributes for ${product.name}`}
                      onClick={() => setClassifying(product)}
                      className="size-8 border-transparent"
                    >
                      <Icon name="categories" size={15} />
                    </IconButton>
                    <IconButton
                      label={`Delete ${product.name}`}
                      onClick={() => setDeleteProduct(product)}
                      className="size-8 border-transparent text-[#9a6d69] hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Icon name="trash" size={15} />
                    </IconButton>
                  </div>
                </td>
              </tr>
              );
            })}
            {!pagedProducts.length && (
              <tr>
                <td colSpan={12} className="px-4 py-14 text-center">
                  <span className="mx-auto flex size-11 items-center justify-center rounded-xl bg-[#f3f5f7] text-[#8b96a5]">
                    <Icon name="products" size={20} />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-[#475467]">
                    {loading ? "Loading products…" : "No products found"}
                  </p>
                  <p className="mt-1 text-xs text-[#98a2b3]">
                    Try changing your search or category filter.
                  </p>
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
        <Pagination
          page={page}
          pageSize={pageSize}
          totalItems={filteredProducts.length}
          onPageChange={setPage}
        />
      </section>

      {ordering && <ProductOrderDialog onClose={() => setOrdering(false)} onSaved={() => {
        setOrdering(false);
        setPage(1);
        setLoading(true);
        setNotice("Product order saved.");
        void load();
      }} />}

      {classifying && classifications[classifying.id] && (
        <ProductClassification
          product={{
            id: classifying.id,
            name: classifying.name,
            ...classifications[classifying.id],
          }}
          onClose={() => setClassifying(null)}
          onSaved={() => {
            setClassifying(null);
            void load();
          }}
        />
      )}
      {formProduct !== undefined && (
        <ProductForm
          product={formProduct ?? undefined}
          existingProducts={products}
          categories={categories}
          categoriesError={categoriesError}
          selectedCategoryIds={
            formProduct ? (classifications[formProduct.id]?.categoryIds ?? []) : []
          }
          selectedCategoryTagIds={
            formProduct ? (classifications[formProduct.id]?.tagIds ?? []) : []
          }
          variants={formProduct ? (productVariants[formProduct.id] ?? []) : []}
          existingImages={formProduct ? (productImages[formProduct.id] ?? []) : []}
          existingVideos={formProduct ? (productVideos[formProduct.id] ?? []) : []}
          details={
            formProduct
              ? productDetails[formProduct.id]
              : {
                  lowStockThreshold: null,
                  description: null,
                  shortDescription: null,
                  material: null,
                  careInstructions: null,
                  descriptionHtml: null,
                  materialHtml: null,
                  careInstructionsHtml: null,
                  deliveryReturnsHtml: null,
                  seoKeywords: null,
                  canonicalUrl: null,
                  productSchemaEnabled: false,
                  tags: [],
                  specifications: [],
                  similarProductIds: [],
                }
          }
          similarOptions={similarOptions}
          similarOptionsError={similarOptionsError}
          onRetrySimilarOptions={() => void loadSimilarOptions()}
          onRetryCategories={() => void loadCategories()}
          onSave={saveProduct}
          onCancel={() => setFormProduct(undefined)}
        />
      )}
      {deleteProduct && (
        <ConfirmDialog
          title="Delete product?"
          description={`“${deleteProduct.name}” will be removed from the catalog.`}
          confirmLabel="Delete product"
          destructive
          onClose={() => setDeleteProduct(null)}
          onConfirm={removeProduct}
        />
      )}
      {viewProduct && (
        <Modal
          title={viewProduct.name}
          description={`${viewProduct.sku} · ${viewProduct.category} · ${viewProduct.brand}`}
          onClose={() => setViewProduct(null)}
          width="max-w-lg"
        >
          <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-6">
            {[
              ["Selling price", `₹${viewProduct.price.toLocaleString("en-IN")}`],
              [
                "Compare-at price",
                viewProduct.compareAt
                  ? `₹${viewProduct.compareAt.toLocaleString("en-IN")}`
                  : "—",
              ],
              ["Inventory", `${viewProduct.stock} units`],
              ["Variants", viewProduct.variants.join(", ") || "No variants"],
              ["Images", `${viewProduct.imageCount} images`],
              ["SEO title", viewProduct.metaTitle || "Not set"],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-[#edf0f4] p-3.5">
                <p className="text-[10px] text-[#8792a2]">{label}</p>
                <p className="mt-1 text-xs font-medium text-[#344054]">{value}</p>
              </div>
            ))}
            <div className="sm:col-span-2">
              <StatusPill status={viewProduct.status} />
            </div>
          </div>
          <div className="flex justify-end border-t border-[#edf0f4] px-5 py-4 sm:px-6">
            <button
              type="button"
              onClick={() => {
                const current = viewProduct;
                setViewProduct(null);
                setFormProduct(current);
              }}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#2c4937] px-3.5 text-xs font-semibold text-white hover:bg-[#233b2d]"
            >
              <Icon name="edit" size={14} />
              Edit product
            </button>
          </div>
        </Modal>
      )}
      {notice && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[80] flex max-w-[calc(100vw-40px)] items-center gap-2 rounded-xl bg-[#263d30] px-4 py-3 text-xs font-medium text-white shadow-xl"
        >
          <Icon name="check" size={15} />
          {notice}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
            className="ml-2 text-white/70 hover:text-white"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
