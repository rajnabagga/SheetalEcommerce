import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { aboutPageKey, aboutPageLayoutSchema, defaultAboutPageLayout, defaultHomepageAbout } from "./about-page.js";
import { MAX_PAGE_HTML_LENGTH, sanitizePageHtml } from "./sanitize-page-html.js";

export const textPagesRouter = Router();
export { sanitizePageHtml } from "./sanitize-page-html.js";

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens.");

export const textPageSchema = z.object({
  title: z.string().trim().min(1).max(180),
  slug: slugSchema,
  contentHtml: z
    .string()
    .max(MAX_PAGE_HTML_LENGTH)
    .transform(sanitizePageHtml)
    .refine(
      (html) => html.replace(/<[^>]*>/g, "").trim().length > 0 || html.includes("<img "),
      "Add some content.",
    ),
  isPublished: z.boolean().default(true),
  aboutLayout: aboutPageLayoutSchema.optional(),
});

const publicSelect = {
  slug: true,
  title: true,
  contentHtml: true,
  updatedAt: true,
} as const;

function duplicateSlug(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

textPagesRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const pages = await prisma.textPage.findMany({
      where: { isPublished: true },
      orderBy: { title: "asc" },
      select: { slug: true, title: true },
    });
    response.json({ data: pages });
  }),
);

textPagesRouter.get(
  "/homepage-about",
  asyncHandler(async (_request, response) => {
    const page = await prisma.textPage.findFirst({
      where: { slug: "about-us" },
      select: { id: true },
    });
    const setting = page
      ? await prisma.storeSetting.findUnique({ where: { key: aboutPageKey(page.id) } })
      : null;
    response.json({
      data: setting ? aboutPageLayoutSchema.parse(setting.value).homepage : defaultHomepageAbout,
    });
  }),
);

textPagesRouter.get(
  "/manage/all",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (_request, response) => {
    const pages = await prisma.textPage.findMany({
      orderBy: { title: "asc" },
    });
    const about = pages.find((page) => page.slug === "about-us");
    const setting = about
      ? await prisma.storeSetting.findUnique({ where: { key: aboutPageKey(about.id) } })
      : null;
    response.json({ data: pages.map((page) => page.id === about?.id
      ? { ...page, aboutLayout: setting ? aboutPageLayoutSchema.parse(setting.value) : defaultAboutPageLayout }
      : page) });
  }),
);

textPagesRouter.get(
  "/slug/:slug",
  asyncHandler(async (request, response) => {
    const slug = slugSchema.parse(request.params.slug);
    const page = await prisma.textPage.findFirst({
      where: { slug, isPublished: true },
      select: { ...publicSelect, id: true },
    });
    if (!page) throw new HttpError(404, "PAGE_NOT_FOUND", "Page was not found.");
    const { id, ...publicPage } = page;
    if (slug !== "about-us") {
      response.json({ data: publicPage });
      return;
    }
    const setting = await prisma.storeSetting.findUnique({ where: { key: aboutPageKey(id) } });
    response.json({ data: {
      ...publicPage,
      aboutLayout: setting ? aboutPageLayoutSchema.parse(setting.value) : defaultAboutPageLayout,
    } });
  }),
);

textPagesRouter.post(
  "/",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const { aboutLayout, ...input } = textPageSchema.parse(request.body);
    if (aboutLayout && input.slug !== "about-us") {
      throw new HttpError(400, "INVALID_PAGE_LAYOUT", "The About Us layout requires the about-us URL.");
    }
    try {
      const page = await prisma.$transaction(async (tx) => {
        const created = await tx.textPage.create({ data: input });
        if (aboutLayout) {
          await tx.storeSetting.create({ data: { key: aboutPageKey(created.id), value: aboutLayout, isPublic: false } });
        }
        return created;
      });
      response.status(201).json({ data: {
        ...page,
        ...(page.slug === "about-us" ? { aboutLayout: aboutLayout ?? defaultAboutPageLayout } : {}),
      } });
    } catch (error) {
      if (duplicateSlug(error)) {
        throw new HttpError(
          409,
          "PAGE_SLUG_TAKEN",
          "Another page already uses this URL.",
        );
      }
      throw error;
    }
  }),
);

textPagesRouter.patch(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const { aboutLayout, ...input } = textPageSchema.parse(request.body);
    if (aboutLayout && input.slug !== "about-us") {
      throw new HttpError(400, "INVALID_PAGE_LAYOUT", "The About Us layout requires the about-us URL.");
    }
    try {
      const { page, savedLayout } = await prisma.$transaction(async (tx) => {
        const updated = await tx.textPage.update({ where: { id }, data: input });
        let savedLayout = aboutLayout;
        if (aboutLayout) {
          const key = aboutPageKey(id);
          await tx.storeSetting.upsert({
            where: { key },
            create: { key, value: aboutLayout, isPublic: false },
            update: { value: aboutLayout, isPublic: false },
          });
        } else if (updated.slug === "about-us") {
          const setting = await tx.storeSetting.findUnique({ where: { key: aboutPageKey(id) } });
          savedLayout = setting ? aboutPageLayoutSchema.parse(setting.value) : defaultAboutPageLayout;
        }
        return { page: updated, savedLayout };
      });
      response.json({ data: { ...page, ...(savedLayout ? { aboutLayout: savedLayout } : {}) } });
    } catch (error) {
      if (duplicateSlug(error)) {
        throw new HttpError(
          409,
          "PAGE_SLUG_TAKEN",
          "Another page already uses this URL.",
        );
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        throw new HttpError(404, "PAGE_NOT_FOUND", "Page was not found.");
      }
      throw error;
    }
  }),
);

textPagesRouter.delete(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const result = await prisma.$transaction(async (tx) => {
      const deleted = await tx.textPage.deleteMany({ where: { id } });
      if (deleted.count) await tx.storeSetting.deleteMany({ where: { key: aboutPageKey(id) } });
      return deleted;
    });
    if (!result.count)
      throw new HttpError(404, "PAGE_NOT_FOUND", "Page was not found.");
    response.status(204).end();
  }),
);
