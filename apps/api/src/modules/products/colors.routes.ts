import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

const colorSchema = z.object({
  name: z.string().trim().min(1).max(255),
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Enter a six-digit hex color."),
});

async function colorKey(client: Pick<Prisma.TransactionClient, "$queryRaw">, name: string) {
  const [result] = await client.$queryRaw<{ key: string }[]>`SELECT lower(${name.trim()}::text) AS key`;
  return result.key;
}

export async function resolveCatalogColor(transaction: Prisma.TransactionClient, name: string) {
  const color = await transaction.catalogColor.findUnique({
    where: { nameKey: await colorKey(transaction, name) },
    select: { name: true },
  });
  if (!color) throw new HttpError(400, "INVALID_COLOR", "Choose a color from the color catalog.");
  return color.name;
}

export const colorsRouter = Router();
colorsRouter.use(authenticate);

colorsRouter.get("/", requirePermission("catalog.read"), asyncHandler(async (_request, response) => {
  const colors = await prisma.catalogColor.findMany({
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, hex: true },
  });
  response.json({ data: colors });
}));

colorsRouter.post("/", requirePermission("catalog.write"), asyncHandler(async (request, response) => {
  const { name, hex } = colorSchema.parse(request.body);
  const color = await prisma.catalogColor.create({
    data: { name, nameKey: await colorKey(prisma, name), hex: hex.toUpperCase() },
    select: { id: true, name: true, hex: true },
  });
  response.status(201).json({ data: color });
}));

colorsRouter.put("/:id", requirePermission("catalog.write"), asyncHandler(async (request, response) => {
  const id = routeId(request);
  const { name, hex } = colorSchema.parse(request.body);
  const color = await prisma.$transaction(async (transaction) => {
    const previous = await transaction.catalogColor.findUniqueOrThrow({ where: { id } });
    const updated = await transaction.catalogColor.update({
      where: { id },
      data: { name, nameKey: await colorKey(transaction, name), hex: hex.toUpperCase() },
      select: { id: true, name: true, hex: true },
    });
    if (previous.name !== name) {
      await transaction.$executeRaw`
        UPDATE product_variants AS variant
        SET name = left(concat_ws(' / ', ${name}, NULLIF(btrim(size_value.value), '')), 180),
            updated_at = CURRENT_TIMESTAMP
        FROM attribute_values AS value
        JOIN product_attributes AS attribute ON attribute.id = value.product_attribute_id
        LEFT JOIN LATERAL (
          SELECT size.value FROM attribute_values AS size
          JOIN product_attributes AS size_attribute ON size_attribute.id = size.product_attribute_id
          WHERE size.variant_id = value.variant_id AND size_attribute.key = 'size'
          LIMIT 1
        ) AS size_value ON true
        WHERE attribute.key = 'color' AND variant.id = value.variant_id
          AND lower(value.value) = lower(${previous.name})
          AND variant.name = left(concat_ws(' / ', NULLIF(btrim(value.value), ''), NULLIF(btrim(size_value.value), '')), 180)
      `;
      await transaction.attributeValue.updateMany({
        where: { value: { equals: previous.name, mode: "insensitive" }, productAttribute: { key: "color" } },
        data: { value: name },
      });
      await transaction.productImage.updateMany({
        where: { color: { equals: previous.name, mode: "insensitive" } },
        data: { color: name },
      });
      await transaction.productVideo.updateMany({
        where: { color: { equals: previous.name, mode: "insensitive" } },
        data: { color: name },
      });
    }
    return updated;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  response.json({ data: color });
}));

colorsRouter.delete("/:id", requirePermission("catalog.write"), asyncHandler(async (request, response) => {
  const id = routeId(request);
  await prisma.$transaction(async (transaction) => {
    const color = await transaction.catalogColor.findUniqueOrThrow({ where: { id } });
    const [variants, images, videos] = await Promise.all([
      transaction.attributeValue.count({
        where: { value: { equals: color.name, mode: "insensitive" }, productAttribute: { key: "color" } },
      }),
      transaction.productImage.count({ where: { color: { equals: color.name, mode: "insensitive" } } }),
      transaction.productVideo.count({ where: { color: { equals: color.name, mode: "insensitive" } } }),
    ]);
    if (variants || images || videos) {
      throw new HttpError(409, "COLOR_IN_USE", "This color is used by products and cannot be deleted.");
    }
    await transaction.catalogColor.delete({ where: { id } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  response.status(204).end();
}));
