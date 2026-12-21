export type CatalogProduct = {
  id: string;
  slug: string;
  urlSlug: string;
  name: string;
  description: string | null;
  shortDescription: string | null;
  material: string | null;
  careInstructions: string | null;
  specifications: { name: string; value: string }[];
  descriptionHtml: string | null;
  materialHtml: string | null;
  careInstructionsHtml: string | null;
  deliveryReturnsHtml: string | null;
  price: string;
  currency: string;
  compareAtPrice: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seoKeywords: string | null;
  canonicalUrl: string | null;
  productSchemaEnabled: boolean;
  hasOgImage: boolean;
  reviewSummary: { averageRating: number | null; count: number };
  similarProducts: {
    similarProduct: {
      id: string;
      slug: string;
      urlSlug: string;
      name: string;
      price: string;
      categories: { category: { slug: string; isActive: boolean; deletedAt: string | null } }[];
      images: { url: string; altText: string | null; isPrimary: boolean }[];
    };
  }[];
  categories: {
    category: {
      name: string;
      slug: string;
      isActive: boolean;
      deletedAt: string | null;
      sizeChart: {
        id: string;
        name: string;
        columns: string[];
        rows: string[][];
        hasMeasurementImage: boolean;
        updatedAt: string;
      } | null;
    };
  }[];
  images: {
    id: string;
    url: string;
    altText: string | null;
    isPrimary: boolean;
    color: string | null;
  }[];
  videos: {
    id: string;
    color: string;
    filename: string;
    mimeType: string;
  }[];
  attributes: {
    id: string;
    key: string;
    name: string;
    isVariantOption: boolean;
    values: { value: string; variantId: string }[];
  }[];
  variants: {
    id: string;
    sku: string;
    name: string;
    priceOverride: string | null;
    compareAtPriceOverride: string | null;
    inStock: boolean;
    lowStockQuantity: number | null;
    attributeValues: { productAttributeId: string; value: string }[];
  }[];
};
