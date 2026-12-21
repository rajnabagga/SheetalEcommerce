import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { promotionImageSchema } from "../banners/homepage-promotion.js";

const measurement = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => {
    const match = /^(\d+(?:\.\d{1,2})?)(?:\s*[-–]\s*(\d+(?:\.\d{1,2})?))?$/.exec(value);
    if (!match) return false;
    const from = Number(match[1]);
    const to = match[2] ? Number(match[2]) : from;
    return from > 0 && to >= from && to <= 1000;
  }, "Enter a positive measurement in inches, or a range such as 32-34.");

export const sizeChartSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    columns: z.array(z.string().trim().min(1).max(80)).min(2).max(8),
    rows: z
      .array(z.array(z.string().trim().min(1).max(80)))
      .min(1)
      .max(100),
    measurementImage: promotionImageSchema.shape.imageUrl.nullable().optional(),
  })
  .superRefine(({ columns, rows }, context) => {
    if (
      new Set(columns.map((value) => value.toLocaleLowerCase())).size !== columns.length
    ) {
      context.addIssue({
        code: "custom",
        path: ["columns"],
        message: "Column names must be unique.",
      });
    }
    const sizes = new Set<string>();
    for (const [index, row] of rows.entries()) {
      if (row.length !== columns.length) {
        context.addIssue({
          code: "custom",
          path: ["rows", index],
          message: "Every row must match the column count.",
        });
        continue;
      }
      if (!row[0]) continue;
      const size = row[0].toLocaleLowerCase();
      if (sizes.has(size))
        context.addIssue({
          code: "custom",
          path: ["rows", index, 0],
          message: "Size names must be unique.",
        });
      sizes.add(size);
      for (const [offset, value] of row.slice(1).entries()) {
        if (!measurement.safeParse(value).success)
          context.addIssue({
            code: "custom",
            path: ["rows", index, offset + 1],
            message:
              "Enter a positive measurement in inches, or a range such as 32-34.",
          });
      }
    }
  });

export const sizeChartsRouter = Router();

sizeChartsRouter.get(
  "/:id/measurement-image",
  asyncHandler(async (request, response) => {
    const chart = await prisma.sizeChart.findFirst({
      where: {
        id: routeId(request),
        categories: { some: { isActive: true, deletedAt: null } },
      },
      select: { measurementImage: true },
    });
    const image = chart?.measurementImage;
    if (!image || !promotionImageSchema.shape.imageUrl.safeParse(image).success) {
      throw new HttpError(404, "IMAGE_NOT_FOUND", "Measurement image was not found.");
    }
    response.set("Cache-Control", "public, max-age=300");
    response.set("Cross-Origin-Resource-Policy", "cross-origin");
    response
      .type("image/jpeg")
      .send(Buffer.from(image.slice("data:image/jpeg;base64,".length), "base64"));
  }),
);

sizeChartsRouter.use(authenticate);

sizeChartsRouter.get(
  "/manage/:id/measurement-image",
  requirePermission("catalog.read"),
  asyncHandler(async (request, response) => {
    const chart = await prisma.sizeChart.findUniqueOrThrow({
      where: { id: routeId(request) },
      select: { measurementImage: true },
    });
    response.set("Cache-Control", "no-store").json({ data: chart });
  }),
);

sizeChartsRouter.get(
  "/",
  requirePermission("catalog.read"),
  asyncHandler(async (_request, response) => {
    const charts = await prisma.sizeChart.findMany({
      orderBy: [{ name: "asc" }, { id: "asc" }],
      omit: { measurementImage: true },
      include: { _count: { select: { categories: true } } },
    });
    response.json({ data: charts });
  }),
);

sizeChartsRouter.post(
  "/",
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const data = sizeChartSchema.parse(request.body);
    const chart = await prisma.sizeChart.create({
      data,
      omit: { measurementImage: true },
    });
    response.status(201).json({ data: chart });
  }),
);

sizeChartsRouter.put(
  "/:id",
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const data = sizeChartSchema.parse(request.body);
    const chart = await prisma.sizeChart.update({
      where: { id },
      data,
      omit: { measurementImage: true },
    });
    response.json({ data: chart });
  }),
);

sizeChartsRouter.delete(
  "/:id",
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const result = await prisma.sizeChart.deleteMany({
      where: { id, categories: { none: {} } },
    });
    if (!result.count) {
      const chart = await prisma.sizeChart.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!chart)
        throw new HttpError(404, "SIZE_CHART_NOT_FOUND", "Size chart was not found.");
      throw new HttpError(
        409,
        "SIZE_CHART_IN_USE",
        "Remove this chart from its categories before deleting it.",
      );
    }
    response.status(204).end();
  }),
);
