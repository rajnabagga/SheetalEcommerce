import { Router } from "express";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { Prisma, ProductStatus, ReviewStatus } from "@prisma/client";
import { productNameUrlBase, productUrlSlug } from "@sheetal/shared";
import { z } from "zod";
import sanitizeHtml from "sanitize-html";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { buildSearchWhere } from "./product-search.js";
import {
  authenticate,
  hasAllPermissions,
  requirePermission,
} from "../../middleware/auth.js";
import { saveProductStock, stockChangesSchema } from "./product-stock.js";
import { resolveCatalogColor } from "./colors.routes.js";
import { videoRange, videoUploadSchema } from "./product-video.js";
import { getGlobalLowStockThreshold, lowStockThresholdSchema } from "../inventory/low-stock.js";
import { automaticSimilarProducts, relatedProductSelect } from "./similar-products.js";

export const productsRouter = Router();

function sendVideo(request: Request, response: Response, video: { content: Uint8Array; mimeType: string }) {
  const content = Buffer.from(video.content);
  const range = videoRange(request.headers.range, content.length);
  response.set({
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
  });
  if (range === false) {
    response.set("Content-Range", `bytes */${content.length}`).status(416).end();
    return;
  }
  response.type(video.mimeType);
  if (range) {
    response.set("Content-Range", `bytes ${range.start}-${range.end}/${content.length}`);
    response.status(206).send(content.subarray(range.start, range.end + 1));
  } else {
    response.send(content);
  }
}

const adminProductOrder: Prisma.ProductOrderByWithRelationInput[] = [
  { sortOrder: { sort: "asc", nulls: "first" } },
  { createdAt: "desc" },
  { id: "asc" },
];

const filterValuesSchema = z.preprocess(
  (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
  z.array(z.string().trim().min(1).max(255)).max(30),
);
const ratingValuesSchema = z.preprocess(
  (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
  z.array(z.enum(["1", "2", "3", "4", "5"])).max(5),
);
const productIdsSchema = z.preprocess(
  (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
  z.array(z.string().uuid()).max(8),
);

const imageSchema = z.object({
  url: z
    .string()
    .max(600_000)
    .refine(
      (value) =>
        value.startsWith("data:")
          ? /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
          : z.string().url().safeParse(value).success,
      "Provide an image URL or an uploaded image.",
    ),
  altText: z.string().max(500).nullable().optional(),
  color: z.string().trim().min(1).max(255).nullable().optional(),
  sortOrder: z.number().int().min(0).default(0),
  isPrimary: z.boolean().default(false),
});

const variantSchema = z.object({
  sku: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(180),
  lowStockThreshold: lowStockThresholdSchema.nullable().optional(),
  priceOverride: z.number().positive().nullable().optional(),
  compareAtPriceOverride: z.number().positive().nullable().optional(),
  color: z.string().trim().min(1).max(255).nullable().optional(),
  size: z.string().trim().min(1).max(255).nullable().optional(),
});

function validateVariantPrices(
  variants: { priceOverride?: number | null; compareAtPriceOverride?: number | null }[],
  context: z.RefinementCtx,
) {
  variants.forEach((variant, index) => {
    if (
      variant.priceOverride != null &&
      variant.compareAtPriceOverride != null &&
      variant.priceOverride > variant.compareAtPriceOverride
    ) {
      context.addIssue({
        code: "custom",
        path: [index, "compareAtPriceOverride"],
        message: "Regular price cannot be lower than the selling price.",
      });
    }
  });
}

const similarProductIdsSchema = z
  .array(z.string().uuid())
  .max(100)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Similar products must be unique.",
  );

function sanitizeRichText(value: string) {
  return sanitizeHtml(value, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "em",
      "s",
      "u",
      "ul",
      "ol",
      "li",
      "h2",
      "h3",
      "blockquote",
      "hr",
      "code",
      "pre",
    ],
    allowedAttributes: {},
  });
}

const richTextSchema = z
  .string()
  .max(40_000)
  .transform(sanitizeRichText)
  .nullable()
  .optional();
function sanitizeDeliveryReturns(value: string) {
  return sanitizeHtml(value, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "em",
      "s",
      "u",
      "ul",
      "ol",
      "li",
      "h2",
      "h3",
      "blockquote",
      "hr",
      "code",
      "pre",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "a",
    ],
    allowedAttributes: {
      a: ["href"],
      th: ["colspan", "rowspan"],
      td: ["colspan", "rowspan"],
    },
    allowedSchemes: ["http", "https"],
    allowProtocolRelative: false,
  });
}
const deliveryReturnsSchema = z
  .string()
  .max(40_000)
  .transform(sanitizeDeliveryReturns)
  .nullable()
  .optional();
const categoryTagIdsSchema = z
  .array(z.string().uuid())
  .max(200)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Category attributes must not be duplicated.",
  );
const productTagsSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(50)
  .refine(
    (tags) => new Set(tags.map((tag) => tag.toLowerCase())).size === tags.length,
    "Product tags must be unique.",
  );
const canonicalUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "Provide an HTTP(S) URL without credentials.")
  .nullable()
  .optional();
const ogImageSchema = z
  .string()
  .max(600_000)
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/)
  .nullable()
  .optional();
const specificationsSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(120),
      value: z.string().trim().min(1).max(500),
    }),
  )
  .max(100);

const productFieldsSchema = z.object({
  name: z.string().trim().min(1).max(240),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(260)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().nullable().optional(),
  shortDescription: z
    .string()
    .trim()
    .max(500)
    .transform((value) => value || null)
    .nullable()
    .optional(),
  material: z.string().trim().max(4000).nullable().optional(),
  careInstructions: z.string().trim().max(4000).nullable().optional(),
  descriptionHtml: richTextSchema,
  materialHtml: richTextSchema,
  careInstructionsHtml: richTextSchema,
  deliveryReturnsHtml: deliveryReturnsSchema,
  tags: productTagsSchema.optional(),
  specifications: specificationsSchema.optional(),
  status: z.nativeEnum(ProductStatus).default(ProductStatus.DRAFT),
  price: z.number().positive(),
  compareAtPrice: z.number().positive().nullable().optional(),
  currency: z.string().length(3).default("INR"),
  isTrending: z.boolean().default(false),
  isNewArrival: z.boolean().default(false),
  isCollection: z.boolean().default(false),
  lowStockThreshold: lowStockThresholdSchema.nullable().optional(),
  brandId: z.string().uuid().nullable().optional(),
  categoryIds: z.array(z.string().uuid()).max(50).default([]),
  categoryTagIds: categoryTagIdsSchema.optional(),
  images: z.array(imageSchema).max(20).default([]),
  videos: z.array(videoUploadSchema).max(20).default([]),
  variants: z
    .array(variantSchema)
    .max(100)
    .superRefine(validateVariantPrices)
    .default([]),
  stockChanges: stockChangesSchema.optional(),
  similarProductIds: similarProductIdsSchema.optional(),
  seoTitle: z.string().max(240).nullable().optional(),
  seoDescription: z.string().max(500).nullable().optional(),
  seoKeywords: z.string().trim().max(500).nullable().optional(),
  canonicalUrl: canonicalUrlSchema,
  ogImage: ogImageSchema,
  productSchemaEnabled: z.boolean().optional(),
});

const productSchema = productFieldsSchema.refine(
  (input) =>
    input.compareAtPrice === undefined ||
    input.compareAtPrice === null ||
    input.compareAtPrice > input.price,
  {
    path: ["compareAtPrice"],
    message: "Compare-at price must exceed the product price.",
  },
);
const productUpdateSchema = productFieldsSchema
  .extend({
    appendImages: z.array(imageSchema).max(20).optional(),
    removeVideoIds: z.array(z.string().uuid()).max(20).refine(
      (ids) => new Set(ids).size === ids.length,
      "Video IDs must be unique.",
    ).optional(),
    imageColorRenames: z
      .array(
        z.object({
          from: z.string().trim().min(1).max(255),
          to: z.string().trim().min(1).max(255),
        }),
      )
      .max(100)
      .refine(
        (renames) =>
          new Set(renames.map((rename) => rename.from.toLowerCase())).size ===
          renames.length,
        "Each image color can only be renamed once.",
      )
      .optional(),
    variants: z
      .array(variantSchema.extend({ name: variantSchema.shape.name.optional() }))
      .max(100)
      .superRefine(validateVariantPrices),
  })
  .partial();

function requireStockPermission(
  permissions: string[],
  stockChanges: z.infer<typeof stockChangesSchema> | undefined,
) {
  if (stockChanges?.length && !hasAllPermissions(permissions, ["inventory.write"])) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Inventory permission is required to update stock.",
    );
  }
}

async function saveVariantOptions(
  transaction: Prisma.TransactionClient,
  productId: string,
  variantId: string,
  options: { color?: string | null; size?: string | null },
) {
  for (const [key, name] of [
    ["color", "Color"],
    ["size", "Size"],
  ] as const) {
    const value = options[key];
    if (value === undefined) continue;
    if (value === null) {
      await transaction.attributeValue.deleteMany({
        where: { productId, variantId, productAttribute: { key } },
      });
      continue;
    }
    const normalizedValue = key === "color" ? await resolveCatalogColor(transaction, value) : value;
    const attribute = await transaction.productAttribute.upsert({
      where: { productId_key: { productId, key } },
      create: { productId, key, name, isVariantOption: true },
      update: { isVariantOption: true },
    });
    await transaction.attributeValue.upsert({
      where: {
        productAttributeId_variantId: { productAttributeId: attribute.id, variantId },
      },
      create: { productId, productAttributeId: attribute.id, variantId, value: normalizedValue },
      update: { value: normalizedValue },
    });
  }
}

async function saveSimilarProducts(
  transaction: Prisma.TransactionClient,
  productId: string,
  ids: string[],
) {
  if (ids.includes(productId)) {
    throw new HttpError(
      400,
      "INVALID_SIMILAR_PRODUCTS",
      "A product cannot recommend itself.",
    );
  }
  const count = await transaction.product.count({
    where: { id: { in: ids }, deletedAt: null },
  });
  if (count !== ids.length) {
    throw new HttpError(400, "INVALID_SIMILAR_PRODUCTS", "Choose existing products.");
  }
  await transaction.productRecommendation.deleteMany({ where: { productId } });
  if (ids.length) {
    await transaction.productRecommendation.createMany({
      data: ids.map((similarProductId, sortOrder) => ({
        productId,
        similarProductId,
        sortOrder,
      })),
    });
  }
}

async function validateCategoryTags(
  client: Pick<Prisma.TransactionClient, "categoryTag">,
  categoryIds: string[],
  tagIds: string[],
) {
  if (!tagIds.length) return;
  const count = await client.categoryTag.count({
    where: {
      id: { in: tagIds },
      categoryId: { in: categoryIds },
      category: { deletedAt: null },
    },
  });
  if (count !== tagIds.length) {
    throw new HttpError(
      400,
      "INVALID_CLASSIFICATION",
      "Select attributes belonging to the selected categories.",
    );
  }
}

productsRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        q: z.string().trim().max(160).optional(),
        category: z.string().trim().max(180).optional(),
        categoryTag: z.string().uuid().optional(),
        brand: z.string().trim().max(180).optional(),
        trending: z.enum(["true"]).optional(),
        newArrival: z.enum(["true"]).optional(),
        collection: z.enum(["true"]).optional(),
        sort: z.enum(["featured", "newest", "price_asc", "price_desc", "name"]).default("featured"),
        minPrice: z.coerce.number().nonnegative().optional(),
        maxPrice: z.coerce.number().nonnegative().optional(),
        size: filterValuesSchema,
        color: filterValuesSchema,
        minRating: z.coerce.number().int().min(1).max(5).optional(),
        rating: ratingValuesSchema,
        ids: productIdsSchema,
        availability: z.enum(["in_stock", "out_of_stock"]).optional(),
      })
      .parse(request.query);
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new HttpError(
        400,
        "INVALID_PRICE_RANGE",
        "minPrice cannot exceed maxPrice.",
      );
    }

    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      deletedAt: null,
      ...(query.trending ? { isTrending: true } : {}),
      ...(query.newArrival ? { isNewArrival: true } : {}),
      ...(query.collection ? { isCollection: true } : {}),
      ...(query.category
        ? {
            categories: {
              some: {
                category: { slug: query.category, isActive: true, deletedAt: null },
              },
            },
          }
        : {}),
      ...(query.categoryTag
        ? {
            categoryTags: {
              some: {
                tag: {
                  id: query.categoryTag,
                  category: {
                    isActive: true,
                    deletedAt: null,
                    ...(query.category ? { slug: query.category } : {}),
                  },
                },
              },
            },
          }
        : {}),
      ...(query.brand ? { brand: { slug: query.brand, isActive: true } } : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? {
            price: {
              ...(query.minPrice === undefined
                ? {}
                : { gte: new Prisma.Decimal(query.minPrice) }),
              ...(query.maxPrice === undefined
                ? {}
                : { lte: new Prisma.Decimal(query.maxPrice) }),
            },
          }
        : {}),
    };
    if (query.size.length || query.color.length || query.availability) {
      const variant: Prisma.ProductVariantWhereInput = {
        isActive: true,
        deletedAt: null,
        AND: [
          ...(query.size.length
            ? [
                {
                  attributeValues: {
                    some: {
                      value: { in: query.size, mode: "insensitive" as const },
                      productAttribute: { key: "size", isVariantOption: true },
                    },
                  },
                },
              ]
            : []),
          ...(query.color.length
            ? [
                {
                  attributeValues: {
                    some: {
                      value: { in: query.color, mode: "insensitive" as const },
                      productAttribute: { key: "color", isVariantOption: true },
                    },
                  },
                },
              ]
            : []),
        ],
      };
      const availableVariant: Prisma.ProductVariantWhereInput = {
        ...variant,
        inventory: {
          some: {
            location: { isActive: true },
            quantityOnHand: { gt: prisma.inventory.fields.quantityReserved },
          },
        },
      };
      if (query.availability === "out_of_stock") {
        where.AND = [
          { variants: { none: availableVariant } },
          ...(query.size.length || query.color.length
            ? [{ variants: { some: variant } }]
            : []),
        ];
      } else {
        where.variants = {
          some: query.availability === "in_stock" ? availableVariant : variant,
        };
      }
    }
    if (query.ids.length) {
      const existing = where.AND ? [where.AND].flat() : [];
      where.AND = [...existing, { id: { in: query.ids } }];
    }
    if (query.minRating !== undefined || query.rating.length) {
      const rated = await prisma.review.groupBy({
        by: ["productId"],
        where: {
          status: ReviewStatus.PUBLISHED,
          deletedAt: null,
          product: { is: where },
        },
        _avg: { rating: true },
        ...(query.minRating === undefined
          ? {}
          : { having: { rating: { _avg: { gte: query.minRating } } } }),
      });
      where.id = {
        in: rated.flatMap((item) => {
          const average = item._avg.rating;
          return item.productId &&
            average !== null &&
            (!query.rating.length ||
              query.rating.some((rating) => Number(rating) === Math.round(average)))
            ? [item.productId]
            : [];
        }),
      };
    }
    if (query.q) {
      const searchWhere = await buildSearchWhere(query.q, {
        status: ProductStatus.ACTIVE,
        deletedAt: null,
      });
      const existing = where.AND ? [where.AND].flat() : [];
      where.AND = [...existing, searchWhere];
    }
    const orderBy: Prisma.ProductOrderByWithRelationInput | Prisma.ProductOrderByWithRelationInput[] =
      query.sort === "price_asc"
        ? { price: "asc" }
        : query.sort === "price_desc"
          ? { price: "desc" }
          : query.sort === "name"
            ? { name: "asc" }
            : query.sort === "newest"
              ? { publishedAt: "desc" }
              : [{ sortOrder: { sort: "asc", nulls: "first" } }, { publishedAt: "desc" }, { id: "asc" }];
    const [data, total] = await prisma.$transaction([
      prisma.product.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy,
        omit: { ogImage: true },
        include: {
          brand: true,
          categories: {
            include: {
              category: { omit: { desktopBannerUrl: true, mobileBannerUrl: true } },
            },
          },
          images: { orderBy: { sortOrder: "asc" } },
          variants: {
            where: { isActive: true, deletedAt: null },
            select: { id: true, sku: true, name: true, priceOverride: true },
          },
        },
      }),
      prisma.product.count({ where }),
    ]);
    const reviews = data.length
      ? await prisma.review.groupBy({
          by: ["productId"],
          where: {
            productId: { in: data.map((product) => product.id) },
            status: ReviewStatus.PUBLISHED,
            deletedAt: null,
          },
          _avg: { rating: true },
          _count: { _all: true },
        })
      : [];
    const reviewSummaries = new Map(
      reviews.map((review) => [
        review.productId,
        { averageRating: review._avg.rating, count: review._count._all },
      ]),
    );
    sendPage(
      response,
      data.map((product) => ({
        ...product,
        reviewSummary: reviewSummaries.get(product.id) ?? {
          averageRating: null,
          count: 0,
        },
      })),
      total,
      pagination,
    );
  }),
);

productsRouter.get(
  "/facets",
  asyncHandler(async (request, response) => {
    const { category } = z
      .object({ category: z.string().trim().min(1).max(180) })
      .parse(request.query);
    const categoryProduct: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      deletedAt: null,
      categories: {
        some: { category: { slug: category, isActive: true, deletedAt: null } },
      },
    };
    const [values, reviews, colors] = await Promise.all([
      prisma.attributeValue.findMany({
        where: {
          productAttribute: { key: { in: ["size", "color"] }, isVariantOption: true },
          variant: {
            isActive: true,
            deletedAt: null,
            product: categoryProduct,
          },
        },
        distinct: ["productAttributeId", "value"],
        select: {
          productId: true,
          value: true,
          productAttribute: { select: { key: true } },
        },
      }),
      prisma.review.groupBy({
        by: ["productId"],
        where: {
          status: ReviewStatus.PUBLISHED,
          deletedAt: null,
          product: { is: categoryProduct },
        },
        _avg: { rating: true },
      }),
      prisma.catalogColor.findMany({ select: { name: true, hex: true } }),
    ]);
    const options = (key: string) => {
      const unique = new Map<string, string>();
      for (const item of values) {
        if (item.productAttribute.key !== key) continue;
        const value = item.value.trim();
        if (value && !unique.has(value.toLowerCase()))
          unique.set(value.toLowerCase(), value);
      }
      return [...unique.values()].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
      );
    };
    const colorProducts = new Map<string, { value: string; products: Set<string> }>();
    for (const item of values) {
      if (item.productAttribute.key !== "color" || !item.value.trim()) continue;
      const value = item.value.trim();
      const key = value.toLowerCase();
      const color = colorProducts.get(key) ?? { value, products: new Set<string>() };
      color.products.add(item.productId);
      colorProducts.set(key, color);
    }
    const ratingCounts = [5, 4, 3, 2, 1].map((rating) => ({
      rating,
      count: reviews.filter(
        (item) =>
          item.productId &&
          item._avg.rating !== null &&
          Math.round(item._avg.rating) === rating,
      ).length,
    }));
    const colorHex = new Map(colors.map(({ name, hex }) => [name.trim().toLowerCase(), hex]));
    const colorCounts = [...colorProducts.values()]
      .map(({ value, products }) => ({ value, count: products.size, hex: colorHex.get(value.trim().toLowerCase()) ?? null }))
      .sort((a, b) =>
        a.value.localeCompare(b.value, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );
    response.json({
      data: {
        sizes: options("size"),
        colors: colorCounts.map(({ value }) => value),
        colorCounts,
        ratingCounts,
      },
    });
  }),
);

productsRouter.get(
  "/manage",
  authenticate,
  requirePermission("catalog.read"),
  asyncHandler(async (_request, response) => {
    const data = await prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: adminProductOrder,
      take: 500,
      omit: { ogImage: true },
      include: {
        brand: true,
        categories: {
          where: { category: { deletedAt: null } },
          include: {
            category: { omit: { desktopBannerUrl: true, mobileBannerUrl: true } },
          },
        },
        categoryTags: {
          where: { tag: { category: { deletedAt: null } } },
          select: { tagId: true },
        },
        similarProducts: {
          orderBy: { sortOrder: "asc" },
          select: { similarProductId: true },
        },
        images: { orderBy: { sortOrder: "asc" } },
        videos: {
          orderBy: { createdAt: "asc" },
          select: { id: true, color: true, filename: true, mimeType: true },
        },
        variants: {
          where: { deletedAt: null },
          select: {
            id: true,
            sku: true,
            name: true,
            isActive: true,
            lowStockThreshold: true,
            priceOverride: true,
            compareAtPriceOverride: true,
            attributeValues: {
              include: { productAttribute: { select: { key: true } } },
            },
            inventory: { include: { location: true } },
          },
        },
      },
    });
    const globalThreshold = await getGlobalLowStockThreshold();
    response.json({
      data: data.map((product) => ({
        ...product,
        effectiveLowStockThreshold: product.lowStockThreshold ?? globalThreshold,
      })),
    });
  }),
);

productsRouter.get(
  "/manage/order",
  authenticate,
  requirePermission("catalog.read"),
  asyncHandler(async (_request, response) => {
    const data = await prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: adminProductOrder,
      select: { id: true, name: true, status: true, sortOrder: true },
    });
    response.json({ data });
  }),
);

productsRouter.put(
  "/manage/order",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const { items, expected } = z.object({
      items: z.array(z.string().uuid()).min(1),
      expected: z.array(z.object({ id: z.string().uuid(), sortOrder: z.number().int().min(0).nullable() })).min(1),
    }).parse(request.body);
    const ids = new Set(items);
    if (ids.size !== items.length || expected.length !== items.length ||
      new Set(expected.map((item) => item.id)).size !== expected.length ||
      expected.some((item) => !ids.has(item.id))) {
      throw new HttpError(400, "INVALID_PRODUCT_ORDER", "Provide each product exactly once.");
    }
    await prisma.$transaction(async (transaction) => {
      const current = await transaction.product.findMany({
        where: { deletedAt: null },
        orderBy: adminProductOrder,
        select: { id: true, sortOrder: true },
      });
      if (current.length !== expected.length || current.some((item, index) =>
        item.id !== expected[index].id || item.sortOrder !== expected[index].sortOrder,
      )) {
        throw new HttpError(409, "PRODUCT_ORDER_CHANGED", "Products changed. Reload the product order and try again.");
      }
      const oldOrder = new Map(current.map((item) => [item.id, item.sortOrder]));
      const changes = items.flatMap((id, sortOrder) =>
        oldOrder.get(id) === sortOrder ? [] : [{ id, sort_order: sortOrder }],
      );
      if (changes.length) {
        const updated = await transaction.$executeRaw`
          UPDATE products AS product
          SET sort_order = ordering.sort_order, updated_at = CURRENT_TIMESTAMP
          FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) AS ordering(id uuid, sort_order integer)
          WHERE product.id = ordering.id AND product.deleted_at IS NULL
        `;
        if (updated !== changes.length) {
          throw new HttpError(409, "PRODUCT_ORDER_CHANGED", "Products changed. Reload the product order and try again.");
        }
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json({ data: { updated: items.length } });
  }),
);

productsRouter.get(
  "/manage/summary",
  authenticate,
  requirePermission("catalog.read"),
  asyncHandler(async (_request, response) => {
    const products = await prisma.product.findMany({
      where: { deletedAt: null },
      select: {
        status: true,
        lowStockThreshold: true,
        variants: {
          where: { isActive: true, deletedAt: null },
          select: {
            inventory: {
              where: { location: { isActive: true } },
              select: { quantityOnHand: true, quantityReserved: true },
            },
          },
        },
      },
    });
    const globalThreshold = await getGlobalLowStockThreshold();
    const summary = { total: products.length, active: 0, draft: 0, lowStock: 0 };
    for (const product of products) {
      if (product.status === ProductStatus.DRAFT) summary.draft += 1;
      if (product.status !== ProductStatus.ACTIVE) continue;
      summary.active += 1;
      const available = product.variants.reduce(
        (total, variant) =>
          total +
          variant.inventory.reduce(
            (sum, row) => sum + Math.max(0, row.quantityOnHand - row.quantityReserved),
            0,
          ),
        0,
      );
      if (available <= (product.lowStockThreshold ?? globalThreshold)) summary.lowStock += 1;
    }
    response.json({ data: summary });
  }),
);

productsRouter.get(
  "/manage/options",
  authenticate,
  requirePermission("catalog.read"),
  asyncHandler(async (_request, response) => {
    const data = await prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, slug: true, status: true },
    });
    response.json({ data });
  }),
);

productsRouter.get(
  "/manage/:id/og-image",
  authenticate,
  requirePermission("catalog.read"),
  asyncHandler(async (request, response) => {
    const product = await prisma.product.findFirstOrThrow({
      where: { id: routeId(request), deletedAt: null },
      select: { ogImage: true },
    });
    response.set("Cache-Control", "no-store").json({ data: product });
  }),
);

productsRouter.put(
  "/:id/classification",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = z
      .object({
        categoryIds: z.array(z.string().uuid()).max(50),
        tagIds: z.array(z.string().uuid()).max(200),
      })
      .parse(request.body);
    if (
      new Set(input.categoryIds).size !== input.categoryIds.length ||
      new Set(input.tagIds).size !== input.tagIds.length
    ) {
      throw new HttpError(
        400,
        "DUPLICATE_CLASSIFICATION",
        "Categories and tags must not be duplicated.",
      );
    }
    await prisma.$transaction(async (transaction) => {
      await transaction.product.findFirstOrThrow({
        where: { id, deletedAt: null },
        select: { id: true },
      });
      const categories = await transaction.category.findMany({
        where: { id: { in: input.categoryIds }, deletedAt: null },
        select: { id: true },
      });
      const tags = await transaction.categoryTag.findMany({
        where: {
          id: { in: input.tagIds },
          categoryId: { in: input.categoryIds },
          category: { deletedAt: null },
        },
        select: { id: true },
      });
      if (
        categories.length !== input.categoryIds.length ||
        tags.length !== input.tagIds.length
      ) {
        throw new HttpError(
          400,
          "INVALID_CLASSIFICATION",
          "Select existing categories and their own tags.",
        );
      }
      await transaction.productCategoryTag.deleteMany({
        where: { productId: id, tag: { category: { deletedAt: null } } },
      });
      await transaction.productCategory.deleteMany({
        where: { productId: id, category: { deletedAt: null } },
      });
      if (input.categoryIds.length)
        await transaction.productCategory.createMany({
          data: input.categoryIds.map((categoryId) => ({ productId: id, categoryId })),
        });
      if (input.tagIds.length)
        await transaction.productCategoryTag.createMany({
          data: input.tagIds.map((tagId) => ({ productId: id, tagId })),
        });
    });
    response.json({ data: { categoryIds: input.categoryIds, tagIds: input.tagIds } });
  }),
);

productsRouter.get(
  "/manage/videos/:id",
  authenticate,
  requirePermission("catalog.read"),
  asyncHandler(async (request, response) => {
    const id = z.string().uuid().parse(request.params.id);
    const video = await prisma.productVideo.findFirst({
      where: { id, product: { deletedAt: null } },
      select: { content: true, mimeType: true },
    });
    if (!video) throw new HttpError(404, "VIDEO_NOT_FOUND", "Video was not found.");
    sendVideo(request, response, video);
  }),
);

productsRouter.get(
  "/media/videos/:id",
  asyncHandler(async (request, response) => {
    const id = z.string().uuid().parse(request.params.id);
    const video = await prisma.productVideo.findFirst({
      where: {
        id,
        product: { status: ProductStatus.ACTIVE, deletedAt: null },
      },
      select: { content: true, mimeType: true },
    });
    if (!video) throw new HttpError(404, "VIDEO_NOT_FOUND", "Video was not found.");
    sendVideo(request, response, video);
  }),
);

productsRouter.get(
  "/:slug/og-image",
  asyncHandler(async (request, response) => {
    const slug = z.string().trim().min(1).max(260).parse(request.params.slug);
    const product = await prisma.product.findFirst({
      where: { slug, status: ProductStatus.ACTIVE, deletedAt: null },
      select: { ogImage: true },
    });
    const match = product?.ogImage?.match(
      /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/,
    );
    if (!match) throw new HttpError(404, "IMAGE_NOT_FOUND", "Image was not found.");
    response.set("Cache-Control", "public, max-age=300");
    response.type(`image/${match[1]}`).send(Buffer.from(match[2], "base64"));
  }),
);

productsRouter.get(
  "/:slug",
  asyncHandler(async (request, response) => {
    const slug = z.string().trim().min(1).max(260).parse(request.params.slug);
    const lookup = z.enum(["url"]).optional().parse(request.query.lookup);
    const product = await prisma.product.findFirst({
      where: {
        ...(lookup === "url" ? { urlSlug: slug } : { slug }),
        status: ProductStatus.ACTIVE,
        deletedAt: null,
      },
      include: {
        brand: true,
        categories: {
          include: {
            category: {
              omit: { desktopBannerUrl: true, mobileBannerUrl: true },
              include: {
                sizeChart: {
                  select: {
                    id: true,
                    name: true,
                    columns: true,
                    rows: true,
                    measurementImage: true,
                    updatedAt: true,
                  },
                },
              },
            },
          },
        },
        images: { orderBy: { sortOrder: "asc" } },
        videos: {
          orderBy: { createdAt: "asc" },
          select: { id: true, color: true, filename: true, mimeType: true },
        },
        attributes: { include: { values: true } },
        similarProducts: {
          where: { similarProduct: { status: ProductStatus.ACTIVE, deletedAt: null } },
          orderBy: { sortOrder: "asc" },
          select: { similarProduct: { select: relatedProductSelect } },
        },
        variants: {
          where: { isActive: true, deletedAt: null },
          include: {
            attributeValues: true,
            inventory: { where: { location: { isActive: true } } },
          },
        },
      },
    });
    if (!product) {
      throw new HttpError(404, "PRODUCT_NOT_FOUND", "Product was not found.");
    }
    const [reviewSummary, globalThreshold, suggestions] = await Promise.all([
      prisma.review.aggregate({
        where: {
          productId: product.id,
          status: ReviewStatus.PUBLISHED,
          deletedAt: null,
        },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      getGlobalLowStockThreshold(),
      product.categories.some(({ category }) => category.isActive && category.deletedAt === null)
        ? automaticSimilarProducts(prisma, product.id)
        : Promise.resolve([]),
    ]);
    const { variants, ogImage, ...publicProduct } = product;
    response.json({
      data: {
        ...publicProduct,
        similarProducts: [
          ...product.similarProducts,
          ...suggestions.filter(({ similarProduct }) =>
            similarProduct.id !== product.id &&
            !product.similarProducts.some((entry) => entry.similarProduct.id === similarProduct.id),
          ),
        ],
        reviewSummary: {
          averageRating: reviewSummary._avg.rating,
          count: reviewSummary._count._all,
        },
        categories: publicProduct.categories.map((entry) => {
          const chart = entry.category.sizeChart;
          if (!chart) return entry;
          const { measurementImage, ...chartDetails } = chart;
          return {
            ...entry,
            category: {
              ...entry.category,
              sizeChart: {
                ...chartDetails,
                hasMeasurementImage: Boolean(measurementImage),
              },
            },
          };
        }),
        hasOgImage: Boolean(ogImage),
        descriptionHtml: product.descriptionHtml
          ? sanitizeRichText(product.descriptionHtml)
          : null,
        materialHtml: product.materialHtml
          ? sanitizeRichText(product.materialHtml)
          : null,
        careInstructionsHtml: product.careInstructionsHtml
          ? sanitizeRichText(product.careInstructionsHtml)
          : null,
        deliveryReturnsHtml: product.deliveryReturnsHtml
          ? sanitizeDeliveryReturns(product.deliveryReturnsHtml)
          : null,
        variants: variants.map(({ inventory, lowStockThreshold, ...variant }) => {
          const availableQuantity = inventory.reduce(
            (total, stock) => total + Math.max(0, stock.quantityOnHand - stock.quantityReserved),
            0,
          );
          const threshold = lowStockThreshold ?? product.lowStockThreshold ?? globalThreshold;
          return {
            ...variant,
            inStock: availableQuantity > 0,
            availableQuantity,
            lowStockQuantity: availableQuantity > 0 && availableQuantity <= threshold
              ? availableQuantity
              : null,
          };
        }),
      },
    });
  }),
);

productsRouter.post(
  "/",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const input = productSchema.parse(request.body);
    requireStockPermission(request.auth!.permissions, input.stockChanges);
    if (
      [...input.images, ...input.videos].some(
        (image) =>
          image.color &&
          !input.variants.some(
            (variant) => variant.color?.toLowerCase() === image.color?.toLowerCase(),
          ),
      )
    ) {
      throw new HttpError(
        400,
        "INVALID_IMAGE_COLOR",
        "Choose a color used by a variant.",
      );
    }
    if (input.categoryIds.length) {
      const count = await prisma.category.count({
        where: { id: { in: input.categoryIds }, deletedAt: null },
      });
      if (count !== input.categoryIds.length)
        throw new HttpError(
          400,
          "INVALID_CLASSIFICATION",
          "Select existing categories.",
        );
    }
    if (input.categoryTagIds?.length) {
      await validateCategoryTags(prisma, input.categoryIds, input.categoryTagIds);
    }
    const productId = randomUUID();
    const urlBase = productNameUrlBase(input.name);
    let urlSlug = productUrlSlug(urlBase, productId, false);
    const createProduct = (client: Pick<Prisma.TransactionClient, "product">) =>
      client.product.create({
        data: {
          id: productId,
          name: input.name,
          slug: input.slug,
          urlSlug,
          description: input.description,
          shortDescription: input.shortDescription,
          material: input.material,
          careInstructions: input.careInstructions,
          descriptionHtml: input.descriptionHtml,
          materialHtml: input.materialHtml,
          careInstructionsHtml: input.careInstructionsHtml,
          deliveryReturnsHtml: input.deliveryReturnsHtml,
          tags: input.tags ?? [],
          specifications: input.specifications ?? [],
          status: input.status,
          price: new Prisma.Decimal(input.price),
          compareAtPrice:
            input.compareAtPrice == null
              ? null
              : new Prisma.Decimal(input.compareAtPrice),
          currency: input.currency.toUpperCase(),
          isTrending: input.isTrending,
          isNewArrival: input.isNewArrival,
          isCollection: input.isCollection,
          lowStockThreshold: input.lowStockThreshold ?? null,
          brandId: input.brandId ?? null,
          seoTitle: input.seoTitle,
          seoDescription: input.seoDescription,
          seoKeywords: input.seoKeywords,
          canonicalUrl: input.canonicalUrl,
          ogImage: input.ogImage,
          productSchemaEnabled: input.productSchemaEnabled,
          publishedAt: input.status === ProductStatus.ACTIVE ? new Date() : null,
          categories: {
            create: input.categoryIds.map((categoryId) => ({ categoryId })),
          },
          categoryTags: {
            create: (input.categoryTagIds ?? []).map((tagId) => ({ tagId })),
          },
          images: {
            create: input.images,
          },
          videos: {
            create: input.videos,
          },
          variants: {
            create: input.variants.map((variant) => ({
              sku: variant.sku,
              name: variant.name,
              lowStockThreshold: variant.lowStockThreshold ?? null,
              priceOverride:
                variant.priceOverride == null
                  ? null
                  : new Prisma.Decimal(variant.priceOverride),
              compareAtPriceOverride:
                variant.compareAtPriceOverride == null
                  ? null
                  : new Prisma.Decimal(variant.compareAtPriceOverride),
            })),
          },
        },
        include: {
          brand: true,
          categories: {
            include: {
              category: { omit: { desktopBannerUrl: true, mobileBannerUrl: true } },
            },
          },
          images: true,
          variants: true,
        },
      });
    const persistProduct = async () =>
      input.stockChanges?.length ||
      input.similarProductIds?.length ||
      input.variants.some((variant) => variant.color != null || variant.size != null)
        ? await prisma.$transaction(
            async (transaction) => {
              const created = await createProduct(transaction);
              for (const variant of input.variants) {
                if (variant.color === undefined && variant.size === undefined) continue;
                const saved = created.variants.find((item) => item.sku === variant.sku);
                if (!saved)
                  throw new HttpError(
                    500,
                    "VARIANT_NOT_CREATED",
                    "Could not save product options.",
                  );
                await saveVariantOptions(transaction, created.id, saved.id, variant);
              }
              if (input.similarProductIds?.length)
                await saveSimilarProducts(
                  transaction,
                  created.id,
                  input.similarProductIds,
                );
              if (input.stockChanges?.length)
                await saveProductStock(
                  transaction,
                  created.id,
                  request.auth!.userId,
                  input.stockChanges,
                );
              return created;
            },
            {
              isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
              ...(input.videos.length ? { timeout: 30_000 } : {}),
            },
          )
        : await createProduct(prisma);
    let product;
    try {
      product = await persistProduct();
    } catch (error) {
      const target = error instanceof Prisma.PrismaClientKnownRequestError ? error.meta?.target : undefined;
      if (
        urlSlug !== urlBase ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002" ||
        !Array.isArray(target) ||
        !target.some((field) => field === "url_slug" || field === "urlSlug")
      ) {
        throw error;
      }
      urlSlug = productUrlSlug(urlBase, productId, true);
      product = await persistProduct();
    }
    response.status(201).json({ data: product });
  }),
);

productsRouter.patch(
  "/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const parsed = productUpdateSchema.parse(request.body);
    // Zod defaults would otherwise overwrite fields the client did not send.
    const sent = request.body as Record<string, unknown>;
    const input = Object.fromEntries(
      Object.entries(parsed).filter(([key]) => key in sent),
    ) as typeof parsed;
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one product field to update.",
      );
    }
    const {
      categoryIds,
      categoryTagIds,
      images,
      variants,
      stockChanges,
      appendImages,
      videos,
      removeVideoIds,
      imageColorRenames,
      similarProductIds,
      ...fields
    } = input;
    if (fields.description !== undefined && fields.descriptionHtml === undefined)
      fields.descriptionHtml = null;
    if (fields.material !== undefined && fields.materialHtml === undefined)
      fields.materialHtml = null;
    if (
      fields.careInstructions !== undefined &&
      fields.careInstructionsHtml === undefined
    )
      fields.careInstructionsHtml = null;
    requireStockPermission(request.auth!.permissions, stockChanges);
    const updated = await prisma.$transaction(
      async (transaction) => {
        const current = await transaction.product.findFirstOrThrow({
          where: { id, deletedAt: null },
          select: { price: true, compareAtPrice: true },
        });
        if (categoryIds) {
          const count = await transaction.category.count({
            where: { id: { in: categoryIds }, deletedAt: null },
          });
          if (count !== categoryIds.length)
            throw new HttpError(
              400,
              "INVALID_CLASSIFICATION",
              "Select existing categories.",
            );
        }
        if (categoryTagIds !== undefined) {
          const selectedCategories =
            categoryIds ??
            (
              await transaction.productCategory.findMany({
                where: { productId: id, category: { deletedAt: null } },
                select: { categoryId: true },
              })
            ).map((category) => category.categoryId);
          await validateCategoryTags(transaction, selectedCategories, categoryTagIds);
        }
        const nextPrice =
          fields.price === undefined ? current.price : new Prisma.Decimal(fields.price);
        const nextCompareAt =
          fields.compareAtPrice === undefined
            ? current.compareAtPrice
            : fields.compareAtPrice === null
              ? null
              : new Prisma.Decimal(fields.compareAtPrice);
        if (nextCompareAt && !nextCompareAt.greaterThan(nextPrice)) {
          throw new HttpError(
            400,
            "INVALID_COMPARE_AT_PRICE",
            "Compare-at price must exceed the product price.",
          );
        }

        await transaction.product.update({
          where: { id, deletedAt: null },
          data: {
            ...fields,
            ...(fields.price === undefined
              ? {}
              : { price: new Prisma.Decimal(fields.price) }),
            ...(fields.compareAtPrice === undefined
              ? {}
              : {
                  compareAtPrice:
                    fields.compareAtPrice === null
                      ? null
                      : new Prisma.Decimal(fields.compareAtPrice),
                }),
            ...(fields.currency === undefined
              ? {}
              : { currency: fields.currency.toUpperCase() }),
            ...(fields.status === ProductStatus.ACTIVE
              ? { publishedAt: new Date() }
              : {}),
          },
        });
        if (categoryIds) {
          await transaction.productCategoryTag.deleteMany({
            where: {
              productId: id,
              tag: {
                categoryId: { notIn: categoryIds },
                category: { deletedAt: null },
              },
            },
          });
          await transaction.productCategory.deleteMany({
            where: { productId: id, category: { deletedAt: null } },
          });
          if (categoryIds.length) {
            await transaction.productCategory.createMany({
              data: categoryIds.map((categoryId) => ({ productId: id, categoryId })),
              skipDuplicates: true,
            });
          }
        }
        if (categoryTagIds !== undefined) {
          await transaction.productCategoryTag.deleteMany({
            where: { productId: id, tag: { category: { deletedAt: null } } },
          });
          if (categoryTagIds.length) {
            await transaction.productCategoryTag.createMany({
              data: categoryTagIds.map((tagId) => ({ productId: id, tagId })),
            });
          }
        }
        if (images) {
          await transaction.productImage.deleteMany({ where: { productId: id } });
          if (images.length) {
            await transaction.productImage.createMany({
              data: images.map((image) => ({ ...image, productId: id })),
            });
          }
        }
        if (variants) {
          for (const variant of variants) {
            const existingVariant = variant.sku
              ? await transaction.productVariant.findFirst({
                  where: { productId: id, sku: variant.sku, deletedAt: null },
                  select: {
                    id: true,
                    priceOverride: true,
                    compareAtPriceOverride: true,
                  },
                })
              : null;
            const { color, size, ...variantFields } = variant;
            if (
              variant.priceOverride !== undefined ||
              variant.compareAtPriceOverride !== undefined
            ) {
              const selling =
                variant.priceOverride === undefined
                  ? existingVariant?.priceOverride
                  : variant.priceOverride;
              const regular =
                variant.compareAtPriceOverride === undefined
                  ? existingVariant?.compareAtPriceOverride
                  : variant.compareAtPriceOverride;
              if (
                selling != null &&
                regular != null &&
                Number(selling) > Number(regular)
              )
                throw new HttpError(
                  400,
                  "INVALID_VARIANT_PRICE",
                  "Regular price cannot be lower than the selling price.",
                );
            }
            const data = {
              ...variantFields,
              priceOverride:
                variant.priceOverride === undefined
                  ? undefined
                  : variant.priceOverride === null
                    ? null
                    : new Prisma.Decimal(variant.priceOverride),
              compareAtPriceOverride:
                variant.compareAtPriceOverride === undefined
                  ? undefined
                  : variant.compareAtPriceOverride === null
                    ? null
                    : new Prisma.Decimal(variant.compareAtPriceOverride),
            };
            let variantId: string;
            if (existingVariant) {
              const updatedVariant = await transaction.productVariant.update({
                where: { id: existingVariant.id },
                data,
              });
              variantId = updatedVariant.id;
            } else {
              if (!data.name) {
                throw new HttpError(
                  400,
                  "INVALID_VARIANT",
                  "A new variant needs a name.",
                );
              }
              const createdVariant = await transaction.productVariant.create({
                data: {
                  productId: id,
                  ...data,
                  name: data.name,
                },
              });
              variantId = createdVariant.id;
            }
            await saveVariantOptions(transaction, id, variantId, { color, size });
          }
        }
        if (
          imageColorRenames?.length ||
          appendImages?.some((image) => image.color) ||
          videos?.length ||
          images?.some((image) => image.color)
        ) {
          const colors = await transaction.attributeValue.findMany({
            where: {
              productId: id,
              productAttribute: { key: "color" },
              variant: { deletedAt: null },
            },
            select: { value: true },
          });
          const validColors = new Set(colors.map(({ value }) => value.toLowerCase()));
          if (
            imageColorRenames?.some(({ to }) => !validColors.has(to.toLowerCase())) ||
            appendImages?.some(
              ({ color }) => color && !validColors.has(color.toLowerCase()),
            ) ||
            videos?.some(({ color }) => !validColors.has(color.toLowerCase())) ||
            images?.some(({ color }) => color && !validColors.has(color.toLowerCase()))
          ) {
            throw new HttpError(
              400,
              "INVALID_IMAGE_COLOR",
              "Choose a color used by a variant.",
            );
          }
        }
        if (imageColorRenames?.length) {
          const existing = await transaction.productImage.findMany({
            where: { productId: id, color: { not: null } },
            select: { id: true, color: true },
          });
          const existingVideos = await transaction.productVideo.findMany({
            where: { productId: id },
            select: { id: true, color: true },
          });
          for (const { from, to } of imageColorRenames) {
            const ids = existing
              .filter((image) => image.color?.toLowerCase() === from.toLowerCase())
              .map((image) => image.id);
            if (ids.length)
              await transaction.productImage.updateMany({
                where: { productId: id, id: { in: ids } },
                data: { color: to },
              });
            const videoIds = existingVideos
              .filter((video) => video.color.toLowerCase() === from.toLowerCase())
              .map((video) => video.id);
            if (videoIds.length)
              await transaction.productVideo.updateMany({
                where: { productId: id, id: { in: videoIds } },
                data: { color: to },
              });
          }
        }
        if (removeVideoIds?.length) {
          const removed = await transaction.productVideo.deleteMany({
            where: { productId: id, id: { in: removeVideoIds } },
          });
          if (removed.count !== removeVideoIds.length) {
            throw new HttpError(400, "INVALID_VIDEO", "A selected video no longer exists on this product.");
          }
        }
        if (videos?.length) {
          const existingCount = await transaction.productVideo.count({ where: { productId: id } });
          if (existingCount + videos.length > 20) {
            throw new HttpError(400, "TOO_MANY_VIDEOS", "A product can have at most 20 videos.");
          }
          await transaction.productVideo.createMany({
            data: videos.map((video) => ({ ...video, productId: id })),
          });
        }
        if (appendImages?.length) {
          const existingImages = await transaction.productImage.findMany({
            where: { productId: id },
            select: { sortOrder: true, isPrimary: true },
          });
          if (existingImages.length + appendImages.length > 20) {
            throw new HttpError(
              400,
              "TOO_MANY_IMAGES",
              "A product can have at most 20 images.",
            );
          }
          const nextOrder =
            Math.max(-1, ...existingImages.map((image) => image.sortOrder)) + 1;
          await transaction.productImage.createMany({
            data: appendImages.map((image, index) => ({
              ...image,
              productId: id,
              sortOrder: nextOrder + index,
              isPrimary: !existingImages.some((item) => item.isPrimary) && index === 0,
            })),
          });
        }
        if (similarProductIds !== undefined)
          await saveSimilarProducts(transaction, id, similarProductIds);
        if (stockChanges?.length)
          await saveProductStock(transaction, id, request.auth!.userId, stockChanges);
        return transaction.product.findUniqueOrThrow({
          where: { id },
          include: {
            brand: true,
            categories: {
              include: {
                category: { omit: { desktopBannerUrl: true, mobileBannerUrl: true } },
              },
            },
            images: { orderBy: { sortOrder: "asc" } },
            variants: { where: { deletedAt: null } },
          },
        });
      },
      stockChanges?.length || appendImages?.length || videos?.length || removeVideoIds?.length || imageColorRenames?.length ||
      variants?.some((variant) => variant.color !== undefined) || images?.some((image) => image.color)
        ? {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            ...(videos?.length ? { timeout: 30_000 } : {}),
          }
        : undefined,
    );
    response.json({ data: updated });
  }),
);

productsRouter.delete(
  "/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    await prisma.product.update({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date(), status: ProductStatus.ARCHIVED },
    });
    response.status(204).end();
  }),
);
