import { Router } from "express";
import { Prisma } from "@prisma/client";
import { isReservedCategorySlug } from "@sheetal/shared";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const categoriesRouter = Router();

const imageSchema = z
  .string()
  .trim()
  .max(600_000)
  .refine(
    (value) =>
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) ||
      z.string().url().safeParse(value).success,
    "Provide an image URL or an uploaded image.",
  )
  .nullable()
  .optional();

const tagSchema = z.object({
  id: z.string().uuid().optional(),
  groupName: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(120),
});

const categorySchema = z.object({
  name: z.string().trim().min(1).max(160),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().nullable().optional(),
  imageUrl: imageSchema,
  desktopBannerUrl: imageSchema,
  mobileBannerUrl: imageSchema,
  bannerHeadline: z.string().trim().max(240).nullable().optional(),
  gstRate: z.number().min(0).max(100).multipleOf(0.01).nullable().optional(),
  hsnCode: z.string().trim().max(20).nullable().optional(),
  seoTitle: z.string().trim().max(240).nullable().optional(),
  seoDescription: z.string().trim().max(500).nullable().optional(),
  tags: z.array(tagSchema).max(200).optional(),
  parentId: z.string().uuid().nullable().optional(),
  sizeChartId: z.string().uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});

async function validateSizeChart(id: string | null | undefined) {
  if (
    id &&
    !(await prisma.sizeChart.findUnique({ where: { id }, select: { id: true } }))
  ) {
    throw new HttpError(
      400,
      "INVALID_SIZE_CHART",
      "The selected size chart does not exist.",
    );
  }
}

async function validateParent(
  categoryId: string | undefined,
  parentId: string | null | undefined,
) {
  if (!parentId) return;
  const visited = new Set<string>();
  let current = await prisma.category.findFirst({
    where: { id: parentId, deletedAt: null },
    select: { id: true, parentId: true },
  });
  if (!current) {
    throw new HttpError(400, "INVALID_PARENT", "The parent category does not exist.");
  }
  while (current) {
    if (current.id === categoryId || visited.has(current.id)) {
      throw new HttpError(
        400,
        "INVALID_PARENT",
        "The parent assignment would create a category cycle.",
      );
    }
    visited.add(current.id);
    current = current.parentId
      ? await prisma.category.findFirst({
          where: { id: current.parentId, deletedAt: null },
          select: { id: true, parentId: true },
        })
      : null;
  }
}

categoriesRouter.get(
  "/navigation",
  asyncHandler(async (_request, response) => {
    const categories = await prisma.category.findMany({
      where: { isActive: true, deletedAt: null, showInHeader: true },
      orderBy: [{ navOrder: "asc" }, { name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        slug: true,
        parentId: true,
        tags: {
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: { id: true, groupName: true, label: true },
        },
      },
    });
    response.json({ data: categories });
  }),
);

categoriesRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const categories = await prisma.category.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        parentId: true,
        name: true,
        slug: true,
        description: true,
        imageUrl: true,
        sortOrder: true,
        isActive: true,
        deletedAt: true,
        createdAt: true,
        updatedAt: true,
        children: {
          where: { isActive: true, deletedAt: null },
          select: {
            id: true,
            parentId: true,
            name: true,
            slug: true,
            description: true,
            imageUrl: true,
            sortOrder: true,
            isActive: true,
            deletedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });
    response.json({ data: categories });
  }),
);

categoriesRouter.put(
  "/navigation/layout",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const { items } = z
      .object({
        items: z
          .array(z.object({ id: z.string().uuid(), showInHeader: z.boolean() }))
          .min(1)
          .max(500),
      })
      .parse(request.body);
    if (new Set(items.map((item) => item.id)).size !== items.length) {
      throw new HttpError(400, "DUPLICATE_CATEGORY", "Each category can appear once.");
    }
    await prisma.$transaction(
      items.map((item, index) =>
        prisma.category.updateMany({
          where: { id: item.id, deletedAt: null },
          data: { navOrder: index, showInHeader: item.showInHeader },
        }),
      ),
    );
    response.json({ data: { updated: items.length } });
  }),
);

categoriesRouter.get(
  "/manage",
  authenticate,
  requirePermission("catalog.read"),
  asyncHandler(async (_request, response) => {
    const categories = await prisma.category.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
      include: { tags: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } },
    });
    response.json({ data: categories });
  }),
);

categoriesRouter.put(
  "/order",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const { items, expected } = z.object({
      items: z.array(z.string().uuid()).min(1).max(5000),
      expected: z.array(z.object({ id: z.string().uuid(), sortOrder: z.number().int().min(0) })).min(1).max(5000),
    }).parse(request.body);
    const ids = new Set(items);
    if (ids.size !== items.length || expected.length !== items.length ||
      new Set(expected.map((item) => item.id)).size !== expected.length ||
      expected.some((item) => !ids.has(item.id))) {
      throw new HttpError(400, "INVALID_CATEGORY_ORDER", "Provide each category exactly once.");
    }
    await prisma.$transaction(async (transaction) => {
      const current = await transaction.category.findMany({
        where: { deletedAt: null },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
        select: { id: true, sortOrder: true },
      });
      if (current.length !== expected.length || current.some((item, index) =>
        item.id !== expected[index].id || item.sortOrder !== expected[index].sortOrder,
      )) {
        throw new HttpError(409, "CATEGORY_ORDER_CHANGED", "Categories changed. Refresh the list and try again.");
      }
      const oldOrder = new Map(current.map((item) => [item.id, item.sortOrder]));
      const changes = items.flatMap((id, sortOrder) =>
        oldOrder.get(id) === sortOrder ? [] : [{ id, sortOrder }],
      );
      if (changes.length) {
        const updated = await transaction.$executeRaw`
          UPDATE categories AS category
          SET sort_order = ordering.sort_order, updated_at = CURRENT_TIMESTAMP
          FROM (VALUES ${Prisma.join(changes.map(({ id, sortOrder }) =>
            Prisma.sql`(${id}::uuid, ${sortOrder}::integer)`,
          ))}) AS ordering(id, sort_order)
          WHERE category.id = ordering.id AND category.deleted_at IS NULL
        `;
        if (updated !== changes.length) {
          throw new HttpError(409, "CATEGORY_ORDER_CHANGED", "Categories changed. Refresh the list and try again.");
        }
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json({ data: { updated: items.length } });
  }),
);

categoriesRouter.get(
  "/:slug",
  asyncHandler(async (request, response) => {
    const slug = z.string().trim().min(1).max(180).parse(request.params.slug);
    const category = await prisma.category.findFirst({
      where: { slug, isActive: true, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        desktopBannerUrl: true,
        mobileBannerUrl: true,
        bannerHeadline: true,
        seoTitle: true,
        seoDescription: true,
        tags: {
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: { id: true, groupName: true, label: true },
        },
      },
    });
    if (!category)
      throw new HttpError(404, "CATEGORY_NOT_FOUND", "Category was not found.");
    response.json({ data: category });
  }),
);

categoriesRouter.post(
  "/",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const { tags, ...input } = categorySchema.parse(request.body);
    if (isReservedCategorySlug(input.slug)) {
      throw new HttpError(400, "RESERVED_CATEGORY_SLUG", "This category slug is reserved for a storefront page. Choose another slug.");
    }
    await validateParent(undefined, input.parentId);
    await validateSizeChart(input.sizeChartId);
    if (tags?.some((tag) => tag.id)) {
      throw new HttpError(400, "INVALID_TAG", "New categories cannot reuse tag IDs.");
    }
    const category = await prisma.category.create({
      data: {
        ...input,
        tags: {
          create: tags?.map(({ groupName, label }, sortOrder) => ({
            groupName,
            label,
            sortOrder,
          })),
        },
      },
      include: { tags: true },
    });
    response.status(201).json({ data: category });
  }),
);

categoriesRouter.patch(
  "/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const parsed = categorySchema.partial().parse(request.body);
    const input = Object.fromEntries(
      Object.entries(parsed).filter(([key]) => Object.hasOwn(request.body, key)),
    ) as typeof parsed;
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one category field to update.",
      );
    }
    await validateParent(id, input.parentId);
    await validateSizeChart(input.sizeChartId);
    const { tags, ...fields } = input;
    const category = await prisma.$transaction(async (transaction) => {
      const current = await transaction.category.findFirstOrThrow({
        where: { id, deletedAt: null },
        include: { tags: true },
      });
      if (fields.slug && fields.slug !== current.slug && isReservedCategorySlug(fields.slug)) {
        throw new HttpError(400, "RESERVED_CATEGORY_SLUG", "This category slug is reserved for a storefront page. Choose another slug.");
      }
      if (tags) {
        const ids = tags.flatMap((tag) => (tag.id ? [tag.id] : []));
        if (
          new Set(ids).size !== ids.length ||
          ids.some((tagId) => !current.tags.some((tag) => tag.id === tagId))
        ) {
          throw new HttpError(
            400,
            "INVALID_TAG",
            "A tag does not belong to this category.",
          );
        }
        await transaction.categoryTag.deleteMany({
          where: { categoryId: id, id: { notIn: ids } },
        });
        for (const [sortOrder, tag] of tags.entries()) {
          if (tag.id) {
            await transaction.categoryTag.update({
              where: { id: tag.id },
              data: { groupName: tag.groupName, label: tag.label, sortOrder },
            });
          } else {
            await transaction.categoryTag.create({
              data: {
                categoryId: id,
                groupName: tag.groupName,
                label: tag.label,
                sortOrder,
              },
            });
          }
        }
      }
      return transaction.category.update({
        where: { id, deletedAt: null },
        data: fields,
        include: { tags: { orderBy: { sortOrder: "asc" } } },
      });
    });
    response.json({ data: category });
  }),
);

categoriesRouter.delete(
  "/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    await prisma.category.update({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date(), isActive: false, sizeChartId: null },
    });
    response.status(204).end();
  }),
);
