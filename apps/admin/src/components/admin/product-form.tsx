"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "@/components/admin/icon";
import { validateProductPricing } from "@/lib/admin-operations";
import { Modal } from "@/components/admin/ui";
import type { ProductRecord } from "@/lib/admin-data";
import { getAuthData } from "@/lib/auth-client";
import { prepareImage } from "@/lib/prepare-image";
import { apiBaseUrl } from "@/lib/api-base-url";
import { RichTextField, type RichTextValue } from "./rich-text-field";

const fieldClass =
  "mt-1.5 h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054] outline-none transition placeholder:text-[#a0a9b7] focus:border-[#86a58e] focus:ring-3 focus:ring-[#e8f0ea]";
const labelClass = "block text-xs font-medium text-[#475467]";
const productTabs = [
  ["basic", "Basic info"],
  ["variants", "Variant & Stock"],
  ["details", "Specification & Delivery & Returns"],
  ["seo", "SEO & Meta"],
  ["media", "Media Assets"],
  ["similar", "Similar products"],
] as const;

export type CategoryOption = {
  id: string;
  name: string;
  isActive: boolean;
  tags: { id: string; groupName: string; label: string }[];
};
export type SimilarProductOption = {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
};
type Location = { id: string; name: string };
type CatalogColor = { id: string; name: string; hex: string | null };

function SelectedImagePreview({ file }: { file: File }) {
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (imageRef.current) imageRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    // eslint-disable-next-line @next/next/no-img-element -- local file preview
    <img ref={imageRef} alt={`Preview of ${file.name}`} className="size-20 rounded-lg border object-cover" />
  );
}

function SelectedVideoPreview({ file }: { file: File }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (videoRef.current) videoRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return <video ref={videoRef} controls preload="metadata" aria-label={`Preview of ${file.name}`} className="h-28 w-36 rounded-lg border bg-black object-contain" />;
}

function SavedVideoPreview({ video }: { video: ProductVideo }) {
  const [failed, setFailed] = useState(false);
  return (
    <div>
      <video
        controls
        preload="metadata"
        crossOrigin="use-credentials"
        aria-label={`Preview of ${video.filename}`}
        className="h-28 w-36 rounded-lg border bg-black object-contain"
        src={`${apiBaseUrl}/products/manage/videos/${encodeURIComponent(video.id)}`}
        onError={() => setFailed(true)}
        onCanPlay={() => setFailed(false)}
      />
      {failed && <p role="alert" className="text-xs text-rose-700">Video preview could not be loaded.</p>}
    </div>
  );
}

async function encodeVideo(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.onabort = () => reject(new Error(`Reading ${file.name} was cancelled.`));
    reader.onload = () => {
      if (typeof reader.result !== "string" || !reader.result.includes(",")) {
        reject(new Error(`Could not read ${file.name}.`));
        return;
      }
      resolve(reader.result.slice(reader.result.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}

function ColorSelector({
  value,
  colors,
  onChange,
}: {
  value: string;
  colors: CatalogColor[] | null;
  onChange: (value: string) => void;
}) {
  const selected = colors?.find((color) => color.name.toLowerCase() === value.trim().toLowerCase());
  const choices = [
    { id: "", name: "", hex: null },
    ...(value && !selected ? [{ id: "current", name: value, hex: null }] : []),
    ...(colors ?? []),
  ];
  return (
    <details
      className="relative mt-1.5"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary
        aria-label={`Color: ${selected?.name ?? (value || "No color")}`}
        aria-disabled={!colors}
        onClick={(event) => { if (!colors) event.preventDefault(); }}
        className="flex h-10 cursor-pointer list-none items-center gap-2 rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054] outline-none focus:border-[#86a58e] aria-disabled:cursor-not-allowed aria-disabled:opacity-50 [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-[#dfe4eb] bg-[#f3f5f7]" style={selected?.hex ? { backgroundColor: selected.hex } : undefined} />
        <span className="min-w-0 flex-1 truncate">{selected?.name ?? (value || "No color")}</span>
        <span aria-hidden="true">▾</span>
      </summary>
      {colors && (
        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-[#dfe4eb] bg-white py-1 shadow-lg">
          {choices.map((color) => (
            <li key={color.id}>
              <button
                type="button"
                aria-pressed={selected ? selected.id === color.id : value === color.name}
                onClick={(event) => {
                  onChange(color.name);
                  const details = event.currentTarget.closest("details");
                  if (details) {
                    details.open = false;
                    details.querySelector("summary")?.focus();
                  }
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#344054] hover:bg-[#f3f7f4] focus:bg-[#f3f7f4]"
              >
                <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-[#dfe4eb] bg-[#f3f5f7]" style={color.hex ? { backgroundColor: color.hex } : undefined} />
                <span>{color.name ? `${color.name}${color.id === "current" ? " (not in catalog)" : ""}` : "No color"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export type EditableVariant = {
  id: string;
  sku: string;
  name: string;
  isActive: boolean;
  lowStockThreshold: number | null;
  priceOverride: string | null;
  compareAtPriceOverride: string | null;
  attributeValues: { value: string; productAttribute: { key: string } }[];
  inventory: {
    locationId: string;
    quantityOnHand: number;
    quantityReserved: number;
    location: { isActive: boolean };
  }[];
};
type VariantDraft = EditableVariant & {
  isNew: boolean;
  groupId: string;
  color: string;
  size: string;
  regularPrice: string;
  discountedPrice: string;
  thresholdInput: string;
};
type ColorGroup = {
  id: string;
  color: string;
  originalColor: string;
  files: File[];
  videos: File[];
};
type ProductImage = {
  id: string;
  url: string;
  altText: string | null;
  color: string | null;
};
export type ProductVideo = {
  id: string;
  color: string;
  filename: string;
  mimeType: string;
};
export type Specification = { name: string; value: string };
export type ProductEditorData = {
  lowStockThreshold: number | null;
  variants: {
    sku: string;
    name?: string;
    priceOverride?: number | null;
    compareAtPriceOverride?: number | null;
    lowStockThreshold?: number | null;
    color?: string | null;
    size?: string | null;
  }[];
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
  ogImage?: string | null;
  tags: string[];
  specifications: Specification[];
  categoryTagIds: string[];
  similarProductIds: string[];
  stockChanges: {
    sku: string;
    locationId: string;
    available: number;
    expectedAvailable: number;
  }[];
  images: {
    url: string;
    altText: string;
    sortOrder: number;
    isPrimary: boolean;
    color?: string;
  }[];
  videos: { color: string; filename: string; mimeType: string; content: string }[];
  removeVideoIds: string[];
  imageColorRenames: { from: string; to: string }[];
};

export function ProductForm({
  product,
  existingProducts,
  categories,
  categoriesError,
  selectedCategoryIds,
  selectedCategoryTagIds,
  variants,
  existingImages,
  existingVideos,
  details,
  similarOptions,
  similarOptionsError,
  onRetrySimilarOptions,
  onRetryCategories,
  onSave,
  onCancel,
}: {
  product?: ProductRecord;
  existingProducts: ProductRecord[];
  categories: CategoryOption[] | null;
  categoriesError: string;
  selectedCategoryIds: string[];
  selectedCategoryTagIds: string[];
  variants: EditableVariant[];
  existingImages: ProductImage[];
  existingVideos: ProductVideo[];
  details: {
    lowStockThreshold: number | null;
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
  };
  similarOptions: SimilarProductOption[] | null;
  similarOptionsError: string;
  onRetrySimilarOptions: () => void;
  onRetryCategories: () => void;
  onSave: (
    product: ProductRecord,
    categoryIds: string[],
    data: ProductEditorData,
  ) => Promise<void>;
  onCancel: () => void;
}) {
  const [formError, setFormError] = useState("");
  const [activeTab, setActiveTab] = useState("basic");
  const [similarProductIds, setSimilarProductIds] = useState(details.similarProductIds);
  const [selectedImages, setSelectedImages] = useState<File[]>([]);
  const [removeVideoIds, setRemoveVideoIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState(selectedCategoryIds);
  const [categoryTagIds, setCategoryTagIds] = useState(selectedCategoryTagIds);
  const [tags, setTags] = useState(details.tags);
  const [specifications, setSpecifications] = useState(details.specifications);
  const [tagInput, setTagInput] = useState("");
  const [description, setDescription] = useState<RichTextValue>({
    text: details.description ?? "",
    html: details.descriptionHtml,
  });
  const [material, setMaterial] = useState<RichTextValue>({
    text: details.material ?? "",
    html: details.materialHtml,
  });
  const [careInstructions, setCareInstructions] = useState<RichTextValue>({
    text: details.careInstructions ?? "",
    html: details.careInstructionsHtml,
  });
  const [deliveryReturns, setDeliveryReturns] = useState<RichTextValue>({
    text: "",
    html: details.deliveryReturnsHtml,
  });
  const [saving, setSaving] = useState(false);
  const [ogImage, setOgImage] = useState<string | null>(null);
  const [ogImageFile, setOgImageFile] = useState<File | null>(null);
  const [ogImageRemoved, setOgImageRemoved] = useState(false);
  const [ogImageLoading, setOgImageLoading] = useState(Boolean(product));
  const [ogImageError, setOgImageError] = useState("");
  const [ogImageRetry, setOgImageRetry] = useState(0);
  const [locations, setLocations] = useState<Location[] | null>(null);
  const [locationError, setLocationError] = useState("");
  const [catalogColors, setCatalogColors] = useState<CatalogColor[] | null>(null);
  const [colorError, setColorError] = useState("");
  const [colorRetry, setColorRetry] = useState(0);
  const [colorGroups, setColorGroups] = useState<ColorGroup[]>(() => {
    const colors = new Map<string, string>();
    for (const variant of variants) {
      const color =
        variant.attributeValues.find((item) => item.productAttribute.key === "color")
          ?.value ?? "";
      if (!colors.has(color.trim().toLowerCase()))
        colors.set(color.trim().toLowerCase(), color);
    }
    if (!colors.size) colors.set("", "");
    return Array.from(colors, ([id, color]) => ({
      id: `existing:${id}`,
      color,
      originalColor: color,
      files: [],
      videos: [],
    }));
  });
  const [variantDrafts, setVariantDrafts] = useState<VariantDraft[]>(() =>
    variants.length
      ? variants.map((variant) => {
          const color =
            variant.attributeValues.find(
              (item) => item.productAttribute.key === "color",
            )?.value ?? "";
          const hasDiscount =
            variant.priceOverride !== null &&
            variant.compareAtPriceOverride !== null &&
            Number(variant.compareAtPriceOverride) > Number(variant.priceOverride);
          return {
            ...variant,
            isNew: false,
            groupId: `existing:${color.trim().toLowerCase()}`,
            color,
            size:
              variant.attributeValues.find(
                (item) => item.productAttribute.key === "size",
              )?.value ?? "",
            regularPrice: hasDiscount
              ? variant.compareAtPriceOverride!
              : (variant.priceOverride ?? ""),
            discountedPrice: hasDiscount ? variant.priceOverride! : "",
            thresholdInput: variant.lowStockThreshold == null ? "" : String(variant.lowStockThreshold),
          };
        })
      : [
          {
            id: "new-default",
            sku: product?.sku ?? "",
            name: "Default",
            isActive: true,
            lowStockThreshold: null,
            inventory: [],
            priceOverride: null,
            compareAtPriceOverride: null,
            attributeValues: [],
            groupId: "existing:",
            color: "",
            size: "",
            regularPrice: "",
            discountedPrice: "",
            thresholdInput: "",
            isNew: true,
          },
        ],
  );
  const [stockValues, setStockValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!product) return;
    let active = true;
    getAuthData<{ ogImage: string | null }>(`/products/manage/${product.id}/og-image`)
      .then((data) => {
        if (active) {
          setOgImage(data.ogImage);
          setOgImageError("");
          setOgImageLoading(false);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setOgImageError(
            caught instanceof Error ? caught.message : "Could not load OG image.",
          );
          setOgImageLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [product, ogImageRetry]);

  useEffect(() => {
    let active = true;
    getAuthData<Location[]>("/inventory/locations")
      .then((data) => {
        if (active) setLocations(data);
      })
      .catch((caught: unknown) => {
        if (active)
          setLocationError(
            caught instanceof Error
              ? caught.message
              : "Could not load inventory locations.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getAuthData<CatalogColor[]>("/colors")
      .then((data) => {
        if (active) {
          setCatalogColors(data);
          setColorError("");
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setCatalogColors(null);
          setColorError(caught instanceof Error ? caught.message : "Could not load colors.");
        }
      });
    return () => { active = false; };
  }, [colorRetry]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const invalid = Array.from(form.elements).find(
      (
        element,
      ): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
        (element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement) &&
        !element.disabled &&
        !element.validity.valid,
    );
    if (invalid) {
      const tab =
        invalid.closest<HTMLElement>("[data-product-tab]")?.dataset.productTab;
      if (tab) setActiveTab(tab);
      setFormError(invalid.validationMessage || "Please check the product details.");
      window.requestAnimationFrame(() => {
        invalid.focus();
        invalid.reportValidity();
      });
      return;
    }
    const formData = new FormData(form);
    const canonicalUrl = String(formData.get("canonicalUrl") ?? "").trim();
    if (canonicalUrl) {
      try {
        const url = new URL(canonicalUrl);
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
          throw new Error("Invalid canonical URL.");
      } catch {
        setFormError(
          "Canonical URL must be an absolute HTTP(S) URL without credentials.",
        );
        setActiveTab("seo");
        return;
      }
    }
    if (specifications.some((item) => !item.name.trim() || !item.value.trim())) {
      setFormError("Enter a name and value for each specification, or remove the row.");
      setActiveTab("details");
      return;
    }
    if (
      description.text.length > 40_000 ||
      material.text.length > 4000 ||
      [description.html, material.html].some((html) => (html?.length ?? 0) > 40_000)
    ) {
      setFormError("Description or material content is too long.");
      setActiveTab("basic");
      return;
    }
    if (
      careInstructions.text.length > 4000 ||
      (careInstructions.html?.length ?? 0) > 40_000
    ) {
      setFormError("Care instructions are too long.");
      setActiveTab("basic");
      return;
    }
    if (tagInput.trim()) {
      setFormError("Press Enter to add the product tag before saving.");
      setActiveTab("details");
      return;
    }
    if ((deliveryReturns.html?.length ?? 0) > 40_000) {
      setFormError("Delivery and returns content is too long.");
      setActiveTab("details");
      return;
    }
    const name = String(formData.get("name") ?? "").trim();
    const thresholdInput = String(formData.get("lowStockThreshold") ?? "").trim();
    const lowStockThreshold = thresholdInput === "" ? null : Number(thresholdInput);
    if (lowStockThreshold !== null && (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0 || lowStockThreshold > 2_147_483_647)) {
      setFormError("Low-stock threshold must be a whole number between 0 and 2147483647.");
      setActiveTab("variants");
      return;
    }
    if (variantDrafts.some(({ thresholdInput }) => {
      if (thresholdInput.trim() === "") return false;
      const value = Number(thresholdInput);
      return !Number.isInteger(value) || value < 0 || value > 2_147_483_647;
    })) {
      setFormError("Each size low-stock threshold must be a whole number between 0 and 2147483647.");
      setActiveTab("variants");
      return;
    }
    const sku = variantDrafts[0].sku.trim();
    const price = Number(formData.get("price"));
    const compareAt = Number(formData.get("compareAt") || 0);
    const pricingError = validateProductPricing(
      sku,
      price,
      compareAt,
      existingProducts,
      product?.id,
    );
    if (pricingError) {
      setFormError(pricingError);
      setActiveTab("basic");
      return;
    }
    const colorImageCount = colorGroups.reduce(
      (count, group) => count + group.files.length,
      0,
    );
    if (selectedImages.length + colorImageCount + (product?.imageCount ?? 0) > 20) {
      setFormError("A product can have at most 20 images.");
      setActiveTab("media");
      return;
    }
    if (existingVideos.length - removeVideoIds.length + colorGroups.reduce((count, group) => count + group.videos.length, 0) > 20) {
      setFormError("A product can have at most 20 videos.");
      setActiveTab("variants");
      return;
    }
    const skus = variantDrafts.map((variant) => variant.sku.trim());
    if (
      variantDrafts.length > 100 ||
      variantDrafts.some((variant) => !variant.sku.trim()) ||
      new Set(skus).size !== skus.length
    ) {
      setFormError("Use at most 100 sizes, each with a unique SKU.");
      setActiveTab("variants");
      return;
    }
    const colorKeys = colorGroups.map((group) => group.color.trim().toLowerCase());
    if (
      new Set(colorKeys).size !== colorKeys.length ||
      colorGroups.some(
        (group) =>
          !group.color.trim() &&
          (colorGroups.length > 1 ||
            group.files.length > 0 ||
            group.videos.length > 0 ||
            existingVideos.some((video) => video.color.toLowerCase() === group.originalColor.toLowerCase() && !removeVideoIds.includes(video.id)) ||
            existingImages.some(
              (image) =>
                image.color?.toLowerCase() === group.originalColor.toLowerCase() &&
                group.originalColor,
            )),
      )
    ) {
      setFormError(
        "Enter a different color for each group. A color with images or videos cannot be blank.",
      );
      setActiveTab("variants");
      return;
    }
    if (
      variantDrafts.some((variant) => {
        const regular = Number(variant.regularPrice);
        const discounted = Number(variant.discountedPrice);
        return (
          variant.discountedPrice !== "" &&
          (variant.regularPrice === "" || discounted <= 0 || discounted >= regular)
        );
      })
    ) {
      setFormError(
        "Each discounted price must be greater than zero and lower than its size price.",
      );
      setActiveTab("variants");
      return;
    }
    for (const group of colorGroups) {
      const entries = variantDrafts.filter((variant) => variant.groupId === group.id);
      if (!entries.length) {
        setFormError("Each color needs at least one size.");
        setActiveTab("variants");
        return;
      }
      const changed = entries.some((variant) => {
        const original = variants.find((item) => item.id === variant.id);
        const oldSize =
          original?.attributeValues.find((item) => item.productAttribute.key === "size")
            ?.value ?? "";
        return (
          !original || oldSize !== variant.size || group.originalColor !== group.color
        );
      });
      const sizes = entries.map((variant) => variant.size.trim().toLowerCase());
      if (
        changed &&
        entries.length > 1 &&
        (sizes.some((size) => !size) || new Set(sizes).size !== sizes.length)
      ) {
        setFormError("Enter a different size for each SKU within a color.");
        setActiveTab("variants");
        return;
      }
    }
    const metaTitle = String(formData.get("metaTitle") ?? "").trim();
    const metaDescription = String(formData.get("metaDescription") ?? "").trim();
    const values: ProductRecord = {
      id: product?.id ?? `PRD-${Date.now().toString().slice(-4)}`,
      name,
      sku,
      category:
        categories?.find((category) => category.id === categoryIds[0])?.name ?? "",
      brand: String(formData.get("brand") ?? ""),
      price,
      compareAt,
      stock: product?.stock ?? 0,
      status: String(formData.get("status")) as ProductRecord["status"],
      imageTone: product?.imageTone ?? "bg-[#edf0e9] text-[#62745d]",
      imageCount: selectedImages.length + colorImageCount + (product?.imageCount ?? 0),
      variants: variantDrafts.map((variant) => variant.name),
      metaTitle,
      metaDescription,
    };
    setFormError("");
    setSaving(true);
    try {
      const videos: ProductEditorData["videos"] = [];
      for (const group of colorGroups) {
        for (const file of group.videos) {
          videos.push({
            color: group.color.trim(),
            filename: file.name,
            mimeType: file.type,
            content: await encodeVideo(file),
          });
        }
      }
      const images: ProductEditorData["images"] = [];
      for (const [index, file] of selectedImages.entries()) {
        images.push({
          url: await prepareImage(file),
          altText: name,
          sortOrder: index,
          isPrimary: !product?.imageCount && index === 0,
        });
      }
      for (const group of colorGroups) {
        for (const file of group.files) {
          images.push({
            url: await prepareImage(file),
            altText: `${name} - ${group.color.trim()}`,
            sortOrder: images.length,
            isPrimary: !product?.imageCount && images.length === 0,
            color: group.color.trim(),
          });
        }
      }
      let newOgImage: string | undefined;
      if (ogImageFile) {
        try {
          newOgImage = await prepareImage(ogImageFile);
        } catch (caught) {
          setActiveTab("seo");
          throw caught;
        }
      }
      const stockChanges = variantDrafts.flatMap((variant) =>
        (locations ?? []).flatMap((location) => {
          const inventory = variant.inventory.find(
            (item) => item.locationId === location.id,
          );
          const expectedAvailable =
            (inventory?.quantityOnHand ?? 0) - (inventory?.quantityReserved ?? 0);
          const value = stockValues[`${variant.id}:${location.id}`];
          if (value === undefined || Number(value) === expectedAvailable) return [];
          return [
            {
              sku: variant.sku.trim(),
              locationId: location.id,
              available: Number(value),
              expectedAvailable,
            },
          ];
        }),
      );
      const variantChanges = variantDrafts.flatMap((variant) => {
        const original = variants.find((item) => item.id === variant.id);
        const oldColor =
          original?.attributeValues.find(
            (item) => item.productAttribute.key === "color",
          )?.value ?? "";
        const oldSize =
          original?.attributeValues.find((item) => item.productAttribute.key === "size")
            ?.value ?? "";
        const oldHasDiscount =
          original?.priceOverride != null &&
          original.compareAtPriceOverride != null &&
          Number(original.compareAtPriceOverride) > Number(original.priceOverride);
        const oldRegular = oldHasDiscount
          ? original!.compareAtPriceOverride!
          : (original?.priceOverride ?? "");
        const oldDiscount = oldHasDiscount ? original!.priceOverride! : "";
        const priceEdited =
          !original ||
          variant.regularPrice !== oldRegular ||
          variant.discountedPrice !== oldDiscount;
        const priceOverride = variant.regularPrice
          ? Number(variant.discountedPrice || variant.regularPrice)
          : null;
        const compareAtPriceOverride = variant.regularPrice
          ? Number(variant.regularPrice)
          : null;
        const generatedName = (color: string, size: string) =>
          [color.trim(), size.trim()].filter(Boolean).join(" / ").slice(0, 180) ||
          "Default";
        const newName = generatedName(variant.color, variant.size);
        const nameChanged =
          !original ||
          (original.name === generatedName(oldColor, oldSize) &&
            original.name !== newName);
        const priceChanged = priceEdited;
        const colorChanged = !original || variant.color !== oldColor;
        const sizeChanged = !original || variant.size !== oldSize;
        const sizeThreshold = variant.thresholdInput.trim() === "" ? null : Number(variant.thresholdInput);
        const thresholdChanged = !original || sizeThreshold !== original.lowStockThreshold;
        if (!nameChanged && !priceChanged && !colorChanged && !sizeChanged && !thresholdChanged) return [];
        return [
          {
            sku: variant.sku.trim(),
            ...(nameChanged ? { name: newName } : {}),
            ...(priceChanged ? { priceOverride, compareAtPriceOverride } : {}),
            ...(colorChanged ? { color: variant.color.trim() || null } : {}),
            ...(sizeChanged ? { size: variant.size.trim() || null } : {}),
            ...(thresholdChanged ? { lowStockThreshold: sizeThreshold } : {}),
          },
        ];
      });
      await onSave(values, categoryIds, {
        lowStockThreshold,
        variants: variantChanges,
        description: description.text.trim() || null,
        shortDescription: String(formData.get("shortDescription") ?? "").trim() || null,
        material: material.text.trim() || null,
        careInstructions: careInstructions.text.trim() || null,
        descriptionHtml: description.html,
        materialHtml: material.html,
        careInstructionsHtml: careInstructions.html,
        deliveryReturnsHtml: deliveryReturns.html,
        seoKeywords: String(formData.get("seoKeywords") ?? "").trim() || null,
        canonicalUrl: canonicalUrl || null,
        productSchemaEnabled: formData.get("productSchemaEnabled") === "on",
        ...(newOgImage
          ? { ogImage: newOgImage }
          : ogImageRemoved
            ? { ogImage: null }
            : {}),
        tags,
        specifications: specifications.map(({ name, value }) => ({
          name: name.trim(),
          value: value.trim(),
        })),
        categoryTagIds,
        similarProductIds,
        stockChanges,
        images,
        videos,
        removeVideoIds,
        imageColorRenames: colorGroups.flatMap((group) =>
          group.originalColor && group.color.trim() !== group.originalColor
            ? [{ from: group.originalColor, to: group.color.trim() }]
            : [],
        ),
      });
    } catch (caught) {
      setFormError(
        caught instanceof Error ? caught.message : "Could not save product.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={product ? "Edit product" : "Create product"}
      description="Add the details your team needs to keep this product ready to sell."
      onClose={onCancel}
      width="max-w-3xl"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5 px-5 py-5 sm:px-6">
        <div
          className="flex flex-nowrap gap-1 overflow-x-auto border-b border-[#e8ebf0]"
          role="tablist"
          aria-label="Product editor"
        >
          {productTabs.map(([id, label], index) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`product-tab-${id}`}
              aria-selected={activeTab === id}
              aria-controls={`product-panel-${id}`}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setActiveTab(id)}
              onKeyDown={(event) => {
                let next = index;
                if (event.key === "ArrowRight") next = (index + 1) % productTabs.length;
                else if (event.key === "ArrowLeft")
                  next = (index - 1 + productTabs.length) % productTabs.length;
                else if (event.key === "Home") next = 0;
                else if (event.key === "End") next = productTabs.length - 1;
                else return;
                event.preventDefault();
                const nextId = productTabs[next][0];
                setActiveTab(nextId);
                document.getElementById(`product-tab-${nextId}`)?.focus();
              }}
              className={`shrink-0 whitespace-nowrap px-3 py-2 text-xs font-medium ${activeTab === id ? "border-b-2 border-[#345b41] text-[#345b41]" : "text-[#778296]"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          data-product-tab="basic"
          id="product-panel-basic"
          role="tabpanel"
          aria-labelledby="product-tab-basic"
          hidden={activeTab !== "basic"}
          className="grid gap-4 sm:grid-cols-2"
        >
          <label className={`${labelClass} sm:col-span-2`}>
            Product name
            <input
              name="name"
              defaultValue={product?.name}
              placeholder="e.g. Everyday linen shirt"
              required
              maxLength={100}
              className={fieldClass}
            />
          </label>
          <label className={labelClass}>
            SKU
            <input
              name="sku"
              value={variantDrafts[0].sku}
              readOnly={!variantDrafts[0].isNew}
              onChange={(event) => {
                const value = event.target.value;
                setVariantDrafts((current) =>
                  current.map((variant, index) =>
                    index === 0 ? { ...variant, sku: value } : variant,
                  ),
                );
              }}
              placeholder="e.g. SH-LIN-OAT"
              required
              maxLength={40}
              className={fieldClass}
            />
          </label>
          <label className={labelClass}>
            Status
            <select
              name="status"
              defaultValue={product?.status ?? "Draft"}
              className={fieldClass}
            >
              <option>Active</option>
              <option>Draft</option>
              <option>Archived</option>
            </select>
          </label>
          <div className={labelClass}>
            <label htmlFor="product-category">Categories</label>
            <select
              id="product-category"
              value=""
              disabled={!categories || saving}
              onChange={(event) => {
                const id = event.target.value;
                if (id) setCategoryIds((current) => [...current, id]);
              }}
              className={fieldClass}
            >
              <option value="">
                {categories
                  ? "Select a category to add"
                  : categoriesError
                    ? "Categories unavailable"
                    : "Loading categories…"}
              </option>
              {categories?.map((category) => (
                <option
                  key={category.id}
                  value={category.id}
                  disabled={categoryIds.includes(category.id)}
                >
                  {category.name}
                  {!category.isActive && " (inactive)"}
                  {categoryIds.includes(category.id) && " (selected)"}
                </option>
              ))}
            </select>
            {categoriesError && (
              <p role="alert" className="mt-2 text-rose-700">
                {categoriesError}{" "}
                <button type="button" className="underline" onClick={onRetryCategories}>
                  Retry
                </button>
              </p>
            )}
            {categories && categories.length === 0 && (
              <p className="mt-2 text-[#667085]">
                Create categories in Admin → Categories first.
              </p>
            )}
            <ul className="mt-2 flex flex-wrap gap-2">
              {categoryIds.map((id) => {
                const category = categories?.find((item) => item.id === id);
                if (!category) return null;
                return (
                  <li
                    key={id}
                    className="flex items-center gap-2 rounded-full bg-[#edf3ef] px-3 py-1"
                  >
                    {category.name}
                    {!category.isActive && " (inactive)"}
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={`Remove ${category.name} category`}
                      onClick={() => {
                        setCategoryIds((current) =>
                          current.filter((value) => value !== id),
                        );
                        setCategoryTagIds((current) =>
                          current.filter(
                            (value) => !category.tags.some((tag) => tag.id === value),
                          ),
                        );
                      }}
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-[#667085]">
              Removing a category also removes its assigned attributes from this
              product.
            </p>
          </div>
          <label className={labelClass}>
            Brand
            <select
              name="brand"
              defaultValue={product?.brand ?? "Sheetal Studio"}
              className={fieldClass}
              required
            >
              <option>Sheetal Studio</option>
              <option>Sunday Supply</option>
              <option>Form &amp; Field</option>
            </select>
          </label>
          <label className={labelClass}>
            Selling price (₹)
            <input
              name="price"
              type="number"
              min="1"
              step="0.01"
              defaultValue={product?.price ?? ""}
              placeholder="0.00"
              required
              className={fieldClass}
            />
          </label>
          <label className={labelClass}>
            Compare-at price (₹)
            <input
              name="compareAt"
              type="number"
              min="0"
              step="0.01"
              defaultValue={product?.compareAt || ""}
              placeholder="Optional"
              className={fieldClass}
            />
          </label>
          <div className="space-y-4 sm:col-span-2">
            <label className={labelClass}>
              Short description
              <textarea
                name="shortDescription"
                defaultValue={details.shortDescription ?? ""}
                maxLength={500}
                rows={3}
                className="mt-1.5 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e] focus:ring-3 focus:ring-[#e8f0ea]"
              />
              <span className="mt-1 block text-[#667085]">
                Shown below the product code. Maximum 500 characters.
              </span>
            </label>
            <RichTextField
              label="Full description"
              value={description}
              onChange={setDescription}
            />
            <RichTextField label="Material" value={material} onChange={setMaterial} />
            <RichTextField
              label="Care instructions"
              value={careInstructions}
              onChange={setCareInstructions}
            />
          </div>
          <div className="sm:col-span-2">
            <h3 className="text-sm font-semibold">Category attributes</h3>
            <p className="mt-1 text-xs text-[#667085]">
              Select attributes configured for the chosen categories. Manage options in
              Categories.
            </p>
            {categoryIds.length === 0 && (
              <p className="mt-2 text-sm text-[#667085]">Select a category first.</p>
            )}
            {!categories && categoryIds.length > 0 && (
              <p className="mt-2 text-sm text-rose-700">
                Category attributes are unavailable. Retry loading categories above.
              </p>
            )}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {categories
                ?.filter((category) => categoryIds.includes(category.id))
                .map((category) => (
                  <fieldset
                    key={category.id}
                    className="rounded-lg border border-dashed border-[#bdc8d6] p-3"
                  >
                    <legend className="px-1 text-xs font-semibold">
                      {category.name}
                    </legend>
                    {category.tags.length === 0 && (
                      <p className="text-xs text-[#667085]">
                        No attributes configured for this category.
                      </p>
                    )}
                    {[...new Set(category.tags.map((tag) => tag.groupName))].map(
                      (group) => (
                        <div key={group} className="mb-3 last:mb-0">
                          <p className="text-xs font-semibold uppercase">{group}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {category.tags
                              .filter((tag) => tag.groupName === group)
                              .map((tag) => (
                                <label
                                  key={tag.id}
                                  className="flex items-center gap-1 rounded bg-[#f2f5f3] px-2 py-1 text-xs"
                                >
                                  <input
                                    type="checkbox"
                                    checked={categoryTagIds.includes(tag.id)}
                                    onChange={(event) =>
                                      setCategoryTagIds((current) =>
                                        event.target.checked
                                          ? [...current, tag.id]
                                          : current.filter((id) => id !== tag.id),
                                      )
                                    }
                                  />
                                  {tag.label}
                                </label>
                              ))}
                          </div>
                        </div>
                      ),
                    )}
                  </fieldset>
                ))}
            </div>
          </div>
        </div>

        <fieldset
          data-product-tab="variants"
          id="product-panel-variants"
          role="tabpanel"
          aria-labelledby="product-tab-variants"
          hidden={activeTab !== "variants"}
          className="space-y-3 rounded-xl border border-[#e8ebf0] p-4"
        >
          <legend className="px-1 text-xs font-semibold text-[#475467]">
            Variants and available stock
          </legend>
          <p className="text-xs text-[#667085]">
            Enter available stock for each variant and location. Reserved stock is
            preserved.
          </p>
          <label className={`${labelClass} max-w-64`}>
            Product low-stock threshold
            <input
              name="lowStockThreshold"
              type="number"
              min="0"
              max="2147483647"
              step="1"
              defaultValue={details.lowStockThreshold ?? ""}
              placeholder="Use global threshold"
              className={fieldClass}
            />
            <span className="mt-1 block font-normal text-[#667085]">
              Leave blank to use the global threshold in Settings.
            </span>
          </label>
          {!locations && !locationError && (
            <p role="status" className="text-xs">
              Loading inventory locations…
            </p>
          )}
          {locationError && (
            <p role="alert" className="text-xs text-rose-700">
              Stock cannot be edited: {locationError}
            </p>
          )}
          {locations?.length === 0 && (
            <p className="text-xs text-rose-700">
              No active inventory locations. Add a location before entering stock.
            </p>
          )}
          {!catalogColors && !colorError && <p role="status" className="text-xs">Loading colors…</p>}
          {colorError && <p role="alert" className="text-xs text-rose-700">Colors could not be loaded: {colorError} <button type="button" className="underline" onClick={() => { setColorError(""); setColorRetry((value) => value + 1); }}>Retry</button></p>}
          <p className="text-xs text-[#667085]">
            Choose a catalog color, or <a href="/colors" target="_blank" rel="noopener noreferrer" className="underline">manage colors</a> in a new tab.
            {" "}<button type="button" className="underline" onClick={() => { setCatalogColors(null); setColorError(""); setColorRetry((value) => value + 1); }}>Reload colors</button>
          </p>
          {colorGroups.map((group) => {
            const groupVariants = variantDrafts.filter(
              (variant) => variant.groupId === group.id,
            );
            const savedImages = existingImages.filter(
              (image) =>
                group.originalColor &&
                image.color?.toLowerCase() === group.originalColor.toLowerCase(),
            );
            const savedVideos = existingVideos.filter(
              (video) => group.originalColor && video.color.toLowerCase() === group.originalColor.toLowerCase(),
            );
            return (
              <section key={group.id} className="space-y-3 rounded-lg border p-3">
                <div className={labelClass}>
                  <span>Color</span>
                  <ColorSelector
                    colors={catalogColors}
                    value={group.color}
                    onChange={(color) => {
                      setColorGroups((current) =>
                        current.map((item) =>
                          item.id === group.id ? { ...item, color } : item,
                        ),
                      );
                      setVariantDrafts((current) =>
                        current.map((item) =>
                          item.groupId === group.id ? { ...item, color } : item,
                        ),
                      );
                    }}
                  />
                </div>
                <div>
                  <p className={labelClass}>Color images (PNG, JPG or WebP)</p>
                  <label className="mt-2 inline-flex cursor-pointer rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-xs font-semibold text-[#345b41] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#345b41]">
                    Upload images
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      className="sr-only"
                      onChange={(event) => {
                        const files = Array.from(event.currentTarget.files ?? []);
                        setColorGroups((current) =>
                          current.map((item) =>
                            item.id === group.id
                              ? { ...item, files: [...item.files, ...files] }
                              : item,
                          ),
                        );
                        event.currentTarget.value = "";
                      }}
                    />
                  </label>
                </div>
                {savedImages.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {savedImages.map((image) => (
                      // eslint-disable-next-line @next/next/no-img-element -- product images may be uploaded data URLs
                      <img
                        key={image.id}
                        src={image.url}
                        alt={image.altText || "Color image"}
                        className="size-20 rounded-lg border object-cover"
                      />
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-3">
                  {group.files.map((file, index) => (
                    <div key={`${file.name}-${index}`} className="w-24 space-y-1 text-xs text-[#596579]">
                      <SelectedImagePreview file={file} />
                      <p className="break-all">{file.name}</p>
                      <button
                        type="button"
                        className="text-rose-700 underline"
                        aria-label={`Remove ${file.name}`}
                        onClick={() =>
                          setColorGroups((current) =>
                            current.map((item) =>
                              item.id === group.id
                                ? {
                                    ...item,
                                    files: item.files.filter(
                                      (_, fileIndex) => fileIndex !== index,
                                    ),
                                  }
                                : item,
                            ),
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <div>
                  <p className={labelClass}>Color videos (MP4 or WebM, up to 6 MB each)</p>
                  <label className="mt-2 inline-flex cursor-pointer rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-xs font-semibold text-[#345b41] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#345b41]">
                    Upload videos
                    <input
                      type="file"
                      accept="video/mp4,video/webm"
                      multiple
                      className="sr-only"
                      onChange={(event) => {
                        const files = Array.from(event.currentTarget.files ?? []);
                        event.currentTarget.value = "";
                        if (files.some((file) => !["video/mp4", "video/webm"].includes(file.type) || file.size === 0 || file.size > 6 * 1024 * 1024 || file.name.length > 255)) {
                          setFormError("Choose MP4 or WebM videos up to 6 MB each, with filenames of at most 255 characters.");
                          return;
                        }
                        setFormError("");
                        setColorGroups((current) =>
                          current.map((item) =>
                            item.id === group.id ? { ...item, videos: [...item.videos, ...files] } : item,
                          ),
                        );
                      }}
                    />
                  </label>
                  {savedVideos.map((video) => (
                    <div key={video.id} className="mt-2 space-y-1 text-xs text-[#596579]">
                      {!removeVideoIds.includes(video.id) && <SavedVideoPreview video={video} />}
                      <p>{video.filename}{removeVideoIds.includes(video.id) ? " (will be removed)" : ""}</p>
                      <button
                        type="button"
                        className="text-rose-700 underline"
                        aria-label={`${removeVideoIds.includes(video.id) ? "Undo removing" : "Remove"} ${video.filename}`}
                        onClick={() => setRemoveVideoIds((current) =>
                          current.includes(video.id) ? current.filter((id) => id !== video.id) : [...current, video.id],
                        )}
                      >
                        {removeVideoIds.includes(video.id) ? "Undo" : "Remove"}
                      </button>
                    </div>
                  ))}
                  <div className="mt-2 flex flex-wrap gap-3">
                    {group.videos.map((file, index) => (
                      <div key={`${file.name}-${index}`} className="w-36 space-y-1 text-xs text-[#596579]">
                        <SelectedVideoPreview file={file} />
                        <p className="break-all">{file.name}</p>
                        <button
                          type="button"
                          className="text-rose-700 underline"
                          aria-label={`Remove ${file.name}`}
                          onClick={() => setColorGroups((current) =>
                            current.map((item) => item.id === group.id
                              ? { ...item, videos: item.videos.filter((_, fileIndex) => fileIndex !== index) }
                              : item),
                          )}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                {groupVariants.map((variant) => (
                  <div
                    key={variant.id}
                    className="grid gap-3 rounded-lg bg-[#fafbfc] p-3 sm:grid-cols-2"
                  >
                    <label className={labelClass}>
                      Size
                      <input
                        className={fieldClass}
                        value={variant.size}
                        maxLength={255}
                        onChange={(event) => {
                          const size = event.target.value;
                          setVariantDrafts((current) =>
                            current.map((item) =>
                              item.id === variant.id ? { ...item, size } : item,
                            ),
                          );
                        }}
                      />
                    </label>
                    <label className={labelClass}>
                      SKU
                      <input
                        className={fieldClass}
                        value={variant.sku}
                        readOnly={!variant.isNew}
                        required
                        maxLength={100}
                        onChange={(event) => {
                          const sku = event.target.value;
                          setVariantDrafts((current) =>
                            current.map((item) =>
                              item.id === variant.id ? { ...item, sku } : item,
                            ),
                          );
                        }}
                      />
                    </label>
                    <label className={labelClass}>
                      Size low-stock threshold
                      <input
                        className={fieldClass}
                        type="number"
                        min="0"
                        max="2147483647"
                        step="1"
                        placeholder="Use product or global threshold"
                        value={variant.thresholdInput}
                        onChange={(event) => {
                          const thresholdInput = event.target.value;
                          setVariantDrafts((current) =>
                            current.map((item) =>
                              item.id === variant.id ? { ...item, thresholdInput } : item,
                            ),
                          );
                        }}
                      />
                      <span className="mt-1 block text-[#667085]">
                        Leave blank to use the product threshold, then the global threshold.
                      </span>
                    </label>
                    <label className={labelClass}>
                      Price (₹)
                      <input
                        className={fieldClass}
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="Use product price"
                        value={variant.regularPrice}
                        onChange={(event) => {
                          const regularPrice = event.target.value;
                          setVariantDrafts((current) =>
                            current.map((item) =>
                              item.id === variant.id ? { ...item, regularPrice } : item,
                            ),
                          );
                        }}
                      />
                    </label>
                    <label className={labelClass}>
                      Discounted price (₹)
                      <input
                        className={fieldClass}
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="Optional"
                        value={variant.discountedPrice}
                        onChange={(event) => {
                          const discountedPrice = event.target.value;
                          setVariantDrafts((current) =>
                            current.map((item) =>
                              item.id === variant.id
                                ? { ...item, discountedPrice }
                                : item,
                            ),
                          );
                        }}
                      />
                    </label>
                    {!variant.isActive && (
                      <p className="text-xs text-[#667085]">Inactive variant</p>
                    )}
                    {locations?.map((location) => {
                      const row = variant.inventory.find(
                        (item) => item.locationId === location.id,
                      );
                      const available =
                        (row?.quantityOnHand ?? 0) - (row?.quantityReserved ?? 0);
                      const key = `${variant.id}:${location.id}`;
                      return (
                        <label key={location.id} className={labelClass}>
                          {location.name} available
                          <input
                            className={fieldClass}
                            type="number"
                            min="0"
                            max="2147483647"
                            step="1"
                            required
                            disabled={!variant.isActive}
                            value={stockValues[key] ?? String(available)}
                            onChange={(event) => {
                              const value = event.target.value;
                              setStockValues((current) => ({
                                ...current,
                                [key]: value,
                              }));
                            }}
                          />
                          {Boolean(row?.quantityReserved) && (
                            <span className="mt-1 block text-[#667085]">
                              {row?.quantityReserved} reserved
                            </span>
                          )}
                        </label>
                      );
                    })}
                    {variant.isNew &&
                      variant.id !== variantDrafts[0].id &&
                      groupVariants.length > 1 && (
                        <button
                          type="button"
                          className="justify-self-start text-xs text-rose-700 underline"
                          onClick={() =>
                            setVariantDrafts((current) =>
                              current.filter((item) => item.id !== variant.id),
                            )
                          }
                        >
                          Remove size
                        </button>
                      )}
                  </div>
                ))}
                <button
                  type="button"
                  className="mr-4 text-xs font-semibold text-[#345b41] underline"
                  onClick={() =>
                    setVariantDrafts((current) => [
                      ...current,
                      {
                        id: crypto.randomUUID(),
                        sku: "",
                        name: "",
                        isActive: true,
                        lowStockThreshold: null,
                        inventory: [],
                        priceOverride: null,
                        compareAtPriceOverride: null,
                        attributeValues: [],
                        groupId: group.id,
                        color: group.color,
                        size: "",
                        isNew: true,
                        regularPrice: "",
                        discountedPrice: "",
                        thresholdInput: "",
                      },
                    ])
                  }
                >
                  Add size
                </button>
                {groupVariants.every(
                  (variant) => variant.isNew && variant.id !== variantDrafts[0].id,
                ) && (
                  <button
                    type="button"
                    className="text-xs text-rose-700 underline"
                    onClick={() => {
                      setColorGroups((current) =>
                        current.filter((item) => item.id !== group.id),
                      );
                      setVariantDrafts((current) =>
                        current.filter((item) => item.groupId !== group.id),
                      );
                    }}
                  >
                    Remove color
                  </button>
                )}
              </section>
            );
          })}
          <button
            type="button"
            className="text-xs font-semibold text-[#345b41] underline"
            onClick={() => {
              const groupId = crypto.randomUUID();
              setColorGroups((current) => [
                ...current,
                { id: groupId, color: "", originalColor: "", files: [], videos: [] },
              ]);
              setVariantDrafts((current) => [
                ...current,
                {
                  id: crypto.randomUUID(),
                  sku: "",
                  name: "",
                  isActive: true,
                  lowStockThreshold: null,
                  inventory: [],
                  priceOverride: null,
                  compareAtPriceOverride: null,
                  attributeValues: [],
                  groupId,
                  color: "",
                  size: "",
                  isNew: true,
                  regularPrice: "",
                  discountedPrice: "",
                  thresholdInput: "",
                },
              ]);
            }}
          >
            Add color
          </button>
        </fieldset>

        <div
          data-product-tab="details"
          id="product-panel-details"
          role="tabpanel"
          aria-labelledby="product-tab-details"
          hidden={activeTab !== "details"}
          className="space-y-4"
        >
          <section className="overflow-hidden rounded-xl border border-[#dfe4eb]">
            <div className="flex items-center justify-between bg-[#111b32] px-4 py-3 text-white">
              <h3 className="text-sm font-semibold">Specifications</h3>
              <button
                type="button"
                aria-label="Add specification"
                disabled={specifications.length >= 100}
                onClick={() =>
                  setSpecifications((current) => [...current, { name: "", value: "" }])
                }
                className="rounded bg-white/10 p-1.5 hover:bg-white/20 disabled:opacity-40"
              >
                <Icon name="plus" size={16} />
              </button>
            </div>
            <div className="space-y-3 p-4">
              {specifications.length === 0 && (
                <p className="text-xs text-[#667085]">
                  Add specification names and values for this product.
                </p>
              )}
              {specifications.map((specification, index) => (
                <div
                  key={index}
                  className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1fr_2fr_auto]"
                >
                  <label className={labelClass}>
                    <span className="sr-only">Specification {index + 1} name</span>
                    <input
                      aria-label={`Specification ${index + 1} name`}
                      value={specification.name}
                      placeholder="Name, e.g. Fabric"
                      maxLength={120}
                      onChange={(event) => {
                        const name = event.target.value;
                        setSpecifications((current) =>
                          current.map((item, i) =>
                            i === index ? { ...item, name } : item,
                          ),
                        );
                      }}
                      className={fieldClass}
                    />
                  </label>
                  <label className={`${labelClass} col-start-1 sm:col-start-auto`}>
                    <span className="sr-only">Specification {index + 1} value</span>
                    <input
                      aria-label={`Specification ${index + 1} value`}
                      value={specification.value}
                      placeholder="Value, e.g. Cotton"
                      maxLength={500}
                      onChange={(event) => {
                        const value = event.target.value;
                        setSpecifications((current) =>
                          current.map((item, i) =>
                            i === index ? { ...item, value } : item,
                          ),
                        );
                      }}
                      className={fieldClass}
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove specification ${index + 1}`}
                    onClick={() =>
                      setSpecifications((current) =>
                        current.filter((_, i) => i !== index),
                      )
                    }
                    className="col-start-2 row-span-2 row-start-1 mb-2 p-1 text-[#8396b1] hover:text-rose-700 sm:col-start-auto sm:row-span-1 sm:row-start-auto"
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              ))}
            </div>
          </section>
          <RichTextField
            label="Delivery & returns"
            value={deliveryReturns}
            onChange={setDeliveryReturns}
            enableTablesAndLinks
          />
          <div className="rounded-lg border border-dashed border-[#bdc8d6] p-3">
            <label className={labelClass} htmlFor="product-tags">
              Product tags (press Enter)
            </label>
            <input
              id="product-tags"
              value={tagInput}
              maxLength={80}
              onChange={(event) => setTagInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const tag = tagInput.trim();
                if (!tag) return;
                if (tags.length >= 50) {
                  setFormError("A product can have at most 50 tags.");
                } else if (
                  tags.some((item) => item.toLowerCase() === tag.toLowerCase())
                ) {
                  setFormError("Product tags must be unique.");
                } else {
                  setTags((current) => [...current, tag]);
                  setTagInput("");
                  setFormError("");
                }
              }}
              placeholder="e.g. Trending, Premium"
              className={fieldClass}
            />
            <ul className="mt-2 flex flex-wrap gap-2">
              {tags.map((tag) => (
                <li key={tag} className="rounded-full bg-[#edf3ef] px-3 py-1 text-xs">
                  {tag}{" "}
                  <button
                    type="button"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() =>
                      setTags((current) => current.filter((item) => item !== tag))
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div
          data-product-tab="media"
          id="product-panel-media"
          role="tabpanel"
          aria-labelledby="product-tab-media"
          hidden={activeTab !== "media"}
        >
          <p className={labelClass}>Product images</p>
          {existingImages.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {existingImages.map((image) => (
                // eslint-disable-next-line @next/next/no-img-element -- product images may be uploaded data URLs
                <img
                  key={image.id}
                  src={image.url}
                  alt={image.altText || product?.name || "Product image"}
                  className="size-20 rounded-lg border object-cover"
                />
              ))}
            </div>
          )}
          <label className="mt-1.5 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#cfd7df] bg-[#fafbfc] px-4 py-5 text-center transition-colors hover:border-[#8eaa96] hover:bg-[#f5f8f5]">
            <span className="flex size-9 items-center justify-center rounded-lg bg-white text-[#67816d] shadow-sm">
              <Icon name="image" size={17} />
            </span>
            <span className="mt-2 text-xs font-medium text-[#475467]">
              Add product images
            </span>
            <span className="mt-1 text-[10px] text-[#929cac]">
              Select multiple images · PNG, JPG or WebP
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="sr-only"
              onChange={(event) =>
                setSelectedImages(Array.from(event.currentTarget.files ?? []))
              }
            />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {selectedImages.map((file, index) => (
              <span
                key={`${file.name}-${index}`}
                className="inline-flex items-center gap-1 rounded-full bg-[#f0f3f5] px-2.5 py-1 text-[10px] text-[#596579]"
              >
                <Icon name="image" size={12} />
                {file.name}
              </span>
            ))}
            {!selectedImages.length && product && (
              <span className="text-[10px] text-[#929cac]">
                {product.imageCount} existing images will be kept
              </span>
            )}
          </div>
        </div>

        <div
          data-product-tab="seo"
          id="product-panel-seo"
          role="tabpanel"
          aria-labelledby="product-tab-seo"
          hidden={activeTab !== "seo"}
        >
          <div className="grid gap-4">
            <label className={labelClass}>
              Meta title
              <input
                name="metaTitle"
                defaultValue={product?.metaTitle}
                maxLength={70}
                placeholder="Product name | Sheetal"
                className={fieldClass}
              />
            </label>
            <label className={labelClass}>
              Meta description
              <textarea
                name="metaDescription"
                defaultValue={product?.metaDescription}
                rows={3}
                maxLength={180}
                placeholder="A short summary for search results"
                className={`${fieldClass} h-auto py-2`}
              />
            </label>
            <label className={labelClass}>
              Meta keywords
              <input
                name="seoKeywords"
                defaultValue={details.seoKeywords ?? ""}
                maxLength={500}
                placeholder="e.g. silk saree, traditional wear"
                className={fieldClass}
              />
            </label>
            <label className={labelClass}>
              Canonical URL
              <input
                name="canonicalUrl"
                type="url"
                defaultValue={details.canonicalUrl ?? ""}
                maxLength={2048}
                placeholder="https://example.com/products/product"
                className={fieldClass}
              />
            </label>
            <div>
              <label className={labelClass} htmlFor="product-og-image">
                OG image
              </label>
              <input
                id="product-og-image"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="mt-2 block w-full text-sm text-[#475467]"
                onChange={(event) => {
                  setOgImageFile(event.currentTarget.files?.[0] ?? null);
                  setOgImageRemoved(false);
                }}
              />
              <p className="mt-1 text-xs text-[#667085]">
                Upload a PNG, JPEG or WebP image for social previews.
              </p>
              {ogImageLoading && (
                <p role="status" className="mt-2 text-xs">
                  Loading existing image…
                </p>
              )}
              {ogImageError && (
                <p role="alert" className="mt-2 text-xs text-rose-700">
                  {ogImageError}{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setOgImageLoading(true);
                      setOgImageRetry((current) => current + 1);
                    }}
                  >
                    Retry
                  </button>
                </p>
              )}
              {ogImage && !ogImageRemoved && !ogImageFile && (
                <div className="mt-2 flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- stored admin upload preview */}
                  <img
                    src={ogImage}
                    alt="Current OG image"
                    className="h-16 w-24 rounded border object-cover"
                  />
                  <button
                    type="button"
                    className="text-xs text-rose-700 underline"
                    onClick={() => setOgImageRemoved(true)}
                  >
                    Remove OG image
                  </button>
                </div>
              )}
              {ogImageFile && (
                <p className="mt-2 text-xs text-[#475467]">
                  Selected: {ogImageFile.name}
                </p>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm text-[#475467]">
              <input
                type="checkbox"
                name="productSchemaEnabled"
                defaultChecked={details.productSchemaEnabled}
              />
              Enable automatic Product schema
            </label>
          </div>
        </div>

        <div
          data-product-tab="similar"
          id="product-panel-similar"
          role="tabpanel"
          aria-labelledby="product-tab-similar"
          hidden={activeTab !== "similar"}
        >
          <p className="text-xs text-[#667085]">
            Choose products to recommend. Only active products appear on the storefront.
          </p>
          <div className="mt-3 max-h-60 space-y-2 overflow-auto">
            {similarOptions
              ?.filter((candidate) => candidate.id !== product?.id)
              .map((candidate) => (
                <label
                  key={candidate.id}
                  className="flex items-center gap-2 text-sm text-[#475467]"
                >
                  <input
                    type="checkbox"
                    checked={similarProductIds.includes(candidate.id)}
                    onChange={(event) => {
                      setSimilarProductIds((current) =>
                        event.target.checked
                          ? [...current, candidate.id]
                          : current.filter((id) => id !== candidate.id),
                      );
                    }}
                  />
                  {candidate.name} ({candidate.slug}) · {candidate.status}
                </label>
              ))}
            {similarOptions &&
              similarProductIds
                .filter(
                  (id) => !similarOptions.some((candidate) => candidate.id === id),
                )
                .map((id) => (
                  <label
                    key={id}
                    className="flex items-center gap-2 text-sm text-[#a27740]"
                  >
                    <input
                      type="checkbox"
                      checked
                      onChange={() =>
                        setSimilarProductIds((current) =>
                          current.filter((value) => value !== id),
                        )
                      }
                    />
                    Unavailable product ({id}) — uncheck to remove
                  </label>
                ))}
            {!similarOptions && !similarOptionsError && (
              <p role="status" className="text-sm text-[#667085]">
                Loading products…
              </p>
            )}
            {similarOptionsError && (
              <p role="alert" className="text-sm text-rose-700">
                {similarOptionsError}{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={onRetrySimilarOptions}
                >
                  Retry
                </button>
              </p>
            )}
            {similarOptions &&
              similarOptions.filter((candidate) => candidate.id !== product?.id)
                .length === 0 && (
                <p className="text-sm text-[#667085]">
                  No other products are available.
                </p>
              )}
          </div>
        </div>

        {formError && (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {formError}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-[#edf0f4] pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="h-10 rounded-lg border border-[#e3e7ed] px-4 text-sm font-medium text-[#4f5b6d] hover:bg-[#f7f8fa]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!categories || saving}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#2c4937] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#233b2d] disabled:opacity-50"
          >
            <Icon name="check" size={15} />
            {saving ? "Saving…" : product ? "Save changes" : "Create product"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
