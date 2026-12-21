import { randomUUID } from "node:crypto";
import { HomepageSectionStatus, HomepageSectionType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { ARTICLE_KEY_PREFIX, articleSchema } from "./articles.js";

export const articlesRouter = Router();

const articleWhere = {
  key: { startsWith: ARTICLE_KEY_PREFIX },
  type: HomepageSectionType.CUSTOM,
  status: HomepageSectionStatus.PUBLISHED,
} as const;
const select = { id: true, content: true, createdAt: true } as const;

function serialize(article: { id: string; content: unknown; createdAt: Date }) {
  return {
    id: article.id,
    createdAt: article.createdAt,
    ...articleSchema.parse(article.content),
  };
}

articlesRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const { limit } = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).optional(),
      })
      .parse(request.query);
    const articles = await prisma.homepageSection.findMany({
      where: articleWhere,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(limit === undefined ? {} : { take: limit }),
      select,
    });
    response.json({ data: articles.map(serialize) });
  }),
);

articlesRouter.get(
  "/:id",
  asyncHandler(async (request, response) => {
    const article = await prisma.homepageSection.findFirst({
      where: { ...articleWhere, id: routeId(request) },
      select,
    });
    if (!article)
      throw new HttpError(404, "ARTICLE_NOT_FOUND", "Article was not found.");
    response.json({ data: serialize(article) });
  }),
);

articlesRouter.post(
  "/",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const input = articleSchema.parse(request.body);
    const article = await prisma.homepageSection.create({
      data: {
        key: `${ARTICLE_KEY_PREFIX}${randomUUID()}`,
        type: HomepageSectionType.CUSTOM,
        status: HomepageSectionStatus.PUBLISHED,
        content: input,
      },
      select,
    });
    response.status(201).json({ data: serialize(article) });
  }),
);

articlesRouter.patch(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = articleSchema.parse(request.body);
    const article = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.homepageSection.updateMany({
        where: { ...articleWhere, id },
        data: { content: input },
      });
      if (!updated.count)
        throw new HttpError(404, "ARTICLE_NOT_FOUND", "Article was not found.");
      return transaction.homepageSection.findUniqueOrThrow({ where: { id }, select });
    });
    response.json({ data: serialize(article) });
  }),
);

articlesRouter.delete(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const result = await prisma.homepageSection.deleteMany({
      where: { ...articleWhere, id: routeId(request) },
    });
    if (!result.count)
      throw new HttpError(404, "ARTICLE_NOT_FOUND", "Article was not found.");
    response.status(204).end();
  }),
);
