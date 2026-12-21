import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const brandsRouter = Router();

const brandSchema = z.object({
  name: z.string().trim().min(1).max(160),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().nullable().optional(),
  logoUrl: z.string().url().nullable().optional(),
  isActive: z.boolean().default(true),
});

brandsRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const brands = await prisma.brand.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: { name: "asc" },
    });
    response.json({ data: brands });
  }),
);

brandsRouter.post(
  "/",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const input = brandSchema.parse(request.body);
    const brand = await prisma.brand.create({ data: input });
    response.status(201).json({ data: brand });
  }),
);

brandsRouter.patch(
  "/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = brandSchema.partial().parse(request.body);
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one brand field to update.",
      );
    }
    const brand = await prisma.brand.update({
      where: { id, deletedAt: null },
      data: input,
    });
    response.json({ data: brand });
  }),
);

brandsRouter.delete(
  "/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    await prisma.brand.update({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date(), isActive: false },
    });
    response.status(204).end();
  }),
);
