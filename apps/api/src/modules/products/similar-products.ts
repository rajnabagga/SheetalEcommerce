import { Prisma, ProductStatus } from "@prisma/client";

export const relatedProductSelect = {
  id: true,
  slug: true,
  urlSlug: true,
  name: true,
  price: true,
  categories: {
    select: {
      category: { select: { slug: true, isActive: true, deletedAt: true } },
    },
  },
  images: {
    orderBy: { sortOrder: "asc" },
    select: { url: true, altText: true, isPrimary: true },
  },
} satisfies Prisma.ProductSelect;

export async function automaticSimilarProducts(
  client: Pick<Prisma.TransactionClient, "$queryRaw" | "product">,
  productId: string,
) {
  const matches = await client.$queryRaw<{ id: string }[]>`
    WITH source AS (
      SELECT id, name, price, currency, tags, specifications
      FROM products
      WHERE id = ${productId}::uuid AND status = 'ACTIVE' AND deleted_at IS NULL
    ), scored AS (
      SELECT p.id, ABS(p.price - source.price) AS price_difference,
        (
          SELECT COUNT(*)
          FROM product_category_tags source_tag
          JOIN product_category_tags candidate_tag ON candidate_tag.tag_id = source_tag.tag_id
          JOIN category_tags tag ON tag.id = source_tag.tag_id
          JOIN categories c ON c.id = tag.category_id AND c.is_active AND c.deleted_at IS NULL
          WHERE source_tag.product_id = source.id AND candidate_tag.product_id = p.id
        ) + (
          SELECT COUNT(*) FROM (
            SELECT LOWER(BTRIM(value)) FROM UNNEST(source.tags) AS value WHERE BTRIM(value) <> ''
            INTERSECT
            SELECT LOWER(BTRIM(value)) FROM UNNEST(p.tags) AS value WHERE BTRIM(value) <> ''
          ) shared_tags
        ) + (
          SELECT COUNT(*) FROM (
            SELECT word FROM REGEXP_SPLIT_TO_TABLE(LOWER(source.name), '[^[:alnum:]]+') AS word
            WHERE LENGTH(word) >= 3 AND word ~ '[[:alpha:]]'
            INTERSECT
            SELECT word FROM REGEXP_SPLIT_TO_TABLE(LOWER(p.name), '[^[:alnum:]]+') AS word
            WHERE LENGTH(word) >= 3 AND word ~ '[[:alpha:]]'
          ) shared_name_words
        ) + (
          SELECT COUNT(*) FROM (
            SELECT LOWER(BTRIM(item->>'name')), LOWER(BTRIM(item->>'value'))
            FROM JSONB_ARRAY_ELEMENTS(CASE WHEN JSONB_TYPEOF(source.specifications) = 'array' THEN source.specifications ELSE '[]'::jsonb END) AS item
            WHERE BTRIM(item->>'name') <> '' AND BTRIM(item->>'value') <> ''
            INTERSECT
            SELECT LOWER(BTRIM(item->>'name')), LOWER(BTRIM(item->>'value'))
            FROM JSONB_ARRAY_ELEMENTS(CASE WHEN JSONB_TYPEOF(p.specifications) = 'array' THEN p.specifications ELSE '[]'::jsonb END) AS item
            WHERE BTRIM(item->>'name') <> '' AND BTRIM(item->>'value') <> ''
          ) shared_specifications
        ) AS style_matches
      FROM products p
      CROSS JOIN source
      WHERE p.id <> source.id AND p.status = 'ACTIVE' AND p.deleted_at IS NULL
        AND p.currency = source.currency
        AND NOT EXISTS (
          SELECT 1 FROM product_recommendations r
          WHERE r.product_id = source.id AND r.similar_product_id = p.id
        )
        AND EXISTS (
          SELECT 1 FROM product_categories source_category
          JOIN product_categories candidate_category ON candidate_category.category_id = source_category.category_id
          JOIN categories c ON c.id = source_category.category_id AND c.is_active AND c.deleted_at IS NULL
          WHERE source_category.product_id = source.id AND candidate_category.product_id = p.id
        )
    )
    SELECT id FROM scored
    ORDER BY style_matches DESC, price_difference ASC, id ASC
    LIMIT 8
  `;
  if (!matches.length) return [];
  const products = await client.product.findMany({
    where: { id: { in: matches.map(({ id }) => id) }, status: ProductStatus.ACTIVE, deletedAt: null },
    select: relatedProductSelect,
  });
  const byId = new Map(products.map((product) => [product.id, product]));
  return matches.flatMap(({ id }) => {
    const product = byId.get(id);
    return product ? [{ similarProduct: product }] : [];
  });
}
