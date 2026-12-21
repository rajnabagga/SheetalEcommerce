import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { automaticSimilarProducts } from "./similar-products.js";

const databaseUrl = process.env.SIMILAR_PRODUCTS_TEST_DATABASE_URL;

test("automatic recommendations rank style and price and exclude unrelated products", { skip: !databaseUrl }, async () => {
  const client = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const rollback = new Error("rollback recommendation test");
  try {
    await assert.rejects(client.$transaction(async (tx) => {
      const suffix = randomUUID();
      const category = await tx.category.create({ data: { name: "Synthetic category", slug: `test-${suffix}` } });
      const otherCategory = await tx.category.create({ data: { name: "Other", slug: `other-${suffix}` } });
      const inactiveCategory = await tx.category.create({ data: { name: "Inactive", slug: `inactive-${suffix}`, isActive: false } });
      const makeProduct = async (name: string, price: number, options: {
        tags?: string[]; specifications?: { name: string; value: string }[];
        categoryId?: string; status?: "ACTIVE" | "DRAFT"; currency?: string; deletedAt?: Date;
      } = {}) => {
        const slug = `${name}-${suffix}`.toLowerCase();
        return tx.product.create({
          data: {
            name, slug, urlSlug: slug, price, status: options.status ?? "ACTIVE",
            currency: options.currency ?? "INR", tags: options.tags ?? [],
            specifications: options.specifications ?? [], deletedAt: options.deletedAt,
            categories: { create: [{ categoryId: options.categoryId ?? category.id }] },
          },
        });
      };
      const source = await makeProduct("source", 1000, {
        tags: ["Structured", "wool"], specifications: [{ name: "Pattern", value: "Checked" }],
      });
      const style = await makeProduct("style", 1600, {
        tags: ["structured"], specifications: [{ name: "pattern", value: "CHECKED" }],
      });
      const tags = await makeProduct("tags", 1200, { tags: ["STRUCTURED", "wool"] });
      const spec = await makeProduct("spec", 800, { specifications: [{ name: "Pattern", value: "checked" }] });
      const manual = await makeProduct("manual", 1000);
      await tx.productRecommendation.create({ data: { productId: source.id, similarProductId: manual.id, sortOrder: 0 } });
      const tag = await tx.categoryTag.create({ data: { categoryId: category.id, groupName: "Style", label: "Classic" } });
      await tx.productCategoryTag.createMany({ data: [
        { productId: source.id, tagId: tag.id }, { productId: style.id, tagId: tag.id },
      ] });
      const unrelated = await makeProduct("different-category", 1000, { categoryId: otherCategory.id, tags: ["wool"] });
      await makeProduct("draft", 1000, { status: "DRAFT", tags: ["wool"] });
      await makeProduct("deleted", 1000, { deletedAt: new Date(), tags: ["wool"] });
      await makeProduct("different-currency", 1000, { currency: "USD", tags: ["wool"] });
      await makeProduct("inactive-category", 1000, { categoryId: inactiveCategory.id, tags: ["wool"] });
      await tx.productCategory.create({ data: { productId: source.id, categoryId: inactiveCategory.id } });
      for (let i = 0; i < 10; i++) await makeProduct(`price-${i}`, 1000 + i);
      const recommendations = await automaticSimilarProducts(tx, source.id);
      assert.equal(recommendations.length, 8);
      assert.deepEqual(recommendations.slice(0, 3).map((entry) => entry.similarProduct.id), [style.id, tags.id, spec.id]);
      assert.equal(recommendations[3].similarProduct.name, "price-0");
      assert(!recommendations.some((entry) => entry.similarProduct.id === source.id || entry.similarProduct.id === manual.id));
      assert(recommendations.every((entry) => !["draft", "deleted", "different-category", "different-currency", "inactive-category"].includes(entry.similarProduct.name)));
      assert.deepEqual(await automaticSimilarProducts(tx, unrelated.id), []);
      const jackets = await tx.category.create({ data: { name: "Menswear", slug: `menswear-${suffix}` } });
      const jacket = await makeProduct("Men Jacket", 1000, { categoryId: jackets.id });
      const similarJacket = await makeProduct("Men Jacket Beige", 1400, { categoryId: jackets.id });
      await makeProduct("Men Shirt", 1000, { categoryId: jackets.id });
      assert.equal((await automaticSimilarProducts(tx, jacket.id))[0]?.similarProduct.id, similarJacket.id);
      throw rollback;
    }, { timeout: 30000 }), (error) => error === rollback);
  } finally {
    await client.$disconnect();
  }
});
