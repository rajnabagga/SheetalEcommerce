import { randomUUID } from "node:crypto";
import { HomepageSectionStatus, HomepageSectionType } from "@prisma/client";
import { Router } from "express";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { testimonialSchema, TESTIMONIAL_KEY_PREFIX } from "./testimonials.js";

export const testimonialsRouter = Router();

const testimonialWhere = {
  key: { startsWith: TESTIMONIAL_KEY_PREFIX },
  type: HomepageSectionType.CUSTOM,
  status: HomepageSectionStatus.PUBLISHED,
} as const;

function serialize(section: { id: string; content: unknown }) {
  return { id: section.id, ...testimonialSchema.parse(section.content) };
}

testimonialsRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const sections = await prisma.homepageSection.findMany({
      where: testimonialWhere,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, content: true },
    });
    response.json({ data: sections.map(serialize) });
  }),
);

testimonialsRouter.post(
  "/",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const input = testimonialSchema.parse(request.body);
    const section = await prisma.homepageSection.create({
      data: {
        key: `${TESTIMONIAL_KEY_PREFIX}${randomUUID()}`,
        type: HomepageSectionType.CUSTOM,
        status: HomepageSectionStatus.PUBLISHED,
        content: input,
      },
      select: { id: true, content: true },
    });
    response.status(201).json({ data: serialize(section) });
  }),
);

testimonialsRouter.patch(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = testimonialSchema.parse(request.body);
    const section = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.homepageSection.updateMany({
        where: { ...testimonialWhere, id },
        data: { content: input },
      });
      if (!updated.count) {
        throw new HttpError(404, "TESTIMONIAL_NOT_FOUND", "Testimonial was not found.");
      }
      return transaction.homepageSection.findUniqueOrThrow({
        where: { id },
        select: { id: true, content: true },
      });
    });
    response.json({ data: serialize(section) });
  }),
);

testimonialsRouter.delete(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const result = await prisma.homepageSection.deleteMany({
      where: { ...testimonialWhere, id: routeId(request) },
    });
    if (!result.count) {
      throw new HttpError(404, "TESTIMONIAL_NOT_FOUND", "Testimonial was not found.");
    }
    response.status(204).end();
  }),
);
