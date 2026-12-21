import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

export function searchTokens(raw: string) {
  return raw
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 6);
}

// "pants" -> "pant", "dresses" -> "dress", "sarees" -> "saree"
export function tokenVariants(token: string) {
  const variants = new Set([token]);
  if (token.length > 3 && token.endsWith("ies")) variants.add(`${token.slice(0, -3)}y`);
  if (token.length > 3 && token.endsWith("es")) variants.add(token.slice(0, -2));
  if (token.length > 3 && token.endsWith("s")) variants.add(token.slice(0, -1));
  return [...variants];
}

export function editDistance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + cost,
      );
      current[j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length]!;
}

export function allowedTypos(token: string) {
  if (token.length <= 3) return 0;
  return token.length <= 5 ? 1 : 2;
}

export function tokenMatchesWord(token: string, word: string) {
  const limit = allowedTypos(token);
  return tokenVariants(token).some(
    (variant) =>
      word.includes(variant) ||
      editDistance(variant, word, limit) <= limit ||
      (word.length > variant.length &&
        editDistance(variant, word.slice(0, variant.length), limit) <= limit),
  );
}

function exactSearchWhere(tokens: string[]): Prisma.ProductWhereInput {
  return {
    AND: tokens.map((token) => ({
      OR: tokenVariants(token).flatMap((variant) => [
        { name: { contains: variant, mode: "insensitive" as const } },
        { shortDescription: { contains: variant, mode: "insensitive" as const } },
        {
          categories: {
            some: {
              category: {
                name: { contains: variant, mode: "insensitive" as const },
                isActive: true,
                deletedAt: null,
              },
            },
          },
        },
      ]),
    })),
  };
}

/**
 * Builds a product filter for free-text search. Matches names, short
 * descriptions and category names, tolerates plurals, and falls back to a
 * typo-tolerant comparison against product and category names when the exact
 * search finds nothing.
 */
export async function buildSearchWhere(
  raw: string,
  base: Prisma.ProductWhereInput,
): Promise<Prisma.ProductWhereInput> {
  const tokens = searchTokens(raw);
  if (tokens.length === 0) return {};
  const exact = exactSearchWhere(tokens);
  if ((await prisma.product.count({ where: { ...base, ...exact } })) > 0) return exact;

  const candidates = await prisma.product.findMany({
    where: base,
    select: {
      id: true,
      name: true,
      categories: { select: { category: { select: { name: true } } } },
    },
    take: 5000,
  });
  const ids = candidates
    .filter((product) => {
      const words = [
        product.name,
        ...product.categories.map(({ category }) => category.name),
      ]
        .join(" ")
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
      return tokens.every((token) =>
        words.some((word) => tokenMatchesWord(token, word)),
      );
    })
    .map((product) => product.id);
  return { id: { in: ids } };
}
