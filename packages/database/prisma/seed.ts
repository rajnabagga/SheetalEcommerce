import "dotenv/config";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { Prisma, ProductStatus, UserStatus } from "@prisma/client";
import { productNameUrlBase, productUrlSlug } from "@sheetal/shared";
import { prisma } from "../src/client.js";

type AttributeSeed = {
  key: string;
  name: string;
};

type VariantSeed = {
  name: string;
  sku: string;
  values: Record<string, string>;
  quantity: number;
};

type ProductSeed = {
  name: string;
  slug: string;
  description: string;
  price: string;
  compareAtPrice?: string;
  categorySlug: string;
  attributes: AttributeSeed[];
  variants: VariantSeed[];
};

const categories = [
  {
    name: "Clothing",
    slug: "clothing",
    description: "Everyday clothing made to be lived in.",
  },
  {
    name: "Bags",
    slug: "bags",
    description: "Considered companions for wherever the day takes you.",
  },
  {
    name: "Accessories",
    slug: "accessories",
    description: "The finishing touches, kept simple.",
  },
];

const productSeeds: ProductSeed[] = [
  {
    name: "Everyday Linen Shirt",
    slug: "everyday-linen-shirt",
    description: "An easy-fitting linen shirt for everyday wear.",
    price: "2890.00",
    compareAtPrice: "3290.00",
    categorySlug: "clothing",
    attributes: [
      { key: "size", name: "Size" },
      { key: "color", name: "Color" },
    ],
    variants: [
      {
        name: "Oat / Extra Small",
        sku: "SHEETAL-LINEN-OAT-XS",
        values: { size: "XS", color: "Oat" },
        quantity: 12,
      },
      {
        name: "Oat / Small",
        sku: "SHEETAL-LINEN-OAT-S",
        values: { size: "S", color: "Oat" },
        quantity: 20,
      },
      {
        name: "Oat / Medium",
        sku: "SHEETAL-LINEN-OAT-M",
        values: { size: "M", color: "Oat" },
        quantity: 20,
      },
      {
        name: "Oat / Large",
        sku: "SHEETAL-LINEN-OAT-L",
        values: { size: "L", color: "Oat" },
        quantity: 12,
      },
      {
        name: "Oat / Extra Large",
        sku: "SHEETAL-LINEN-OAT-XL",
        values: { size: "XL", color: "Oat" },
        quantity: 8,
      },
    ],
  },
  {
    name: "The Weekend Tote",
    slug: "weekend-tote",
    description: "A roomy, natural-finish tote for days out and about.",
    price: "3490.00",
    categorySlug: "bags",
    attributes: [{ key: "color", name: "Color" }],
    variants: [
      {
        name: "Natural",
        sku: "SHEETAL-TOTE-NATURAL",
        values: { color: "Natural" },
        quantity: 15,
      },
    ],
  },
  {
    name: "Soft Knit Cardigan",
    slug: "soft-knit-cardigan",
    description:
      "A light cotton-blend layer in moss, with a relaxed shoulder and tonal buttons.",
    price: "4290.00",
    compareAtPrice: "4890.00",
    categorySlug: "clothing",
    attributes: [
      { key: "size", name: "Size" },
      { key: "color", name: "Color" },
    ],
    variants: ["XS", "S", "M", "L", "XL"].map((size) => ({
      name: `Moss / ${size}`,
      sku: `SHEETAL-CARDIGAN-MOSS-${size}`,
      values: { size, color: "Moss" },
      quantity: size === "M" ? 20 : 12,
    })),
  },
  {
    name: "Everyday Hoops",
    slug: "everyday-hoops",
    description: "Lightweight recycled-brass hoops finished in a warm gold tone.",
    price: "1690.00",
    categorySlug: "accessories",
    attributes: [{ key: "color", name: "Color" }],
    variants: [
      {
        name: "Gold",
        sku: "SHEETAL-HOOPS-GOLD",
        values: { color: "Gold" },
        quantity: 30,
      },
    ],
  },
  {
    name: "Studio Crossbody",
    slug: "studio-crossbody",
    description:
      "A hands-free chestnut crossbody with an adjustable strap and secure inner pocket.",
    price: "3890.00",
    categorySlug: "bags",
    attributes: [{ key: "color", name: "Color" }],
    variants: [
      {
        name: "Chestnut",
        sku: "SHEETAL-CROSSBODY-CHESTNUT",
        values: { color: "Chestnut" },
        quantity: 14,
      },
    ],
  },
  {
    name: "The Ribbed Tank",
    slug: "ribbed-tank",
    description:
      "A softly ribbed organic-cotton foundation in ivory, made for everyday wear.",
    price: "1490.00",
    categorySlug: "clothing",
    attributes: [
      { key: "size", name: "Size" },
      { key: "color", name: "Color" },
    ],
    variants: ["XS", "S", "M", "L", "XL"].map((size) => ({
      name: `Ivory / ${size}`,
      sku: `SHEETAL-TANK-IVORY-${size}`,
      values: { size, color: "Ivory" },
      quantity: size === "M" ? 20 : 12,
    })),
  },
  {
    name: "Cloud Soft Scarf",
    slug: "soft-scarf",
    description: "An airy cotton-modal scarf in sand, woven for a soft and easy drape.",
    price: "2190.00",
    categorySlug: "accessories",
    attributes: [{ key: "color", name: "Color" }],
    variants: [
      {
        name: "Sand",
        sku: "SHEETAL-SCARF-SAND",
        values: { color: "Sand" },
        quantity: 18,
      },
    ],
  },
  {
    name: "City Shopper",
    slug: "city-shopper",
    description:
      "A structured olive shopper with reinforced handles and a roomy interior.",
    price: "2990.00",
    categorySlug: "bags",
    attributes: [{ key: "color", name: "Color" }],
    variants: [
      {
        name: "Olive",
        sku: "SHEETAL-SHOPPER-OLIVE",
        values: { color: "Olive" },
        quantity: 16,
      },
    ],
  },
];

const permissions = [
  ["catalog.read", "View the product catalog in admin."],
  ["catalog.write", "Create and update catalog records."],
  ["inventory.read", "View inventory and inventory transactions."],
  ["inventory.write", "Manage inventory locations and stock adjustments."],
  ["orders.read", "View customer orders."],
  ["orders.write", "Process orders and returns."],
  ["customers.read", "View customer support information."],
  ["customers.write", "Manage customer accounts."],
  ["payments.read", "View payment records."],
  ["payments.record", "Record payments received outside the platform."],
  ["promotions.read", "View coupons and promotions."],
  ["promotions.write", "Manage coupons and promotions."],
  ["reviews.read", "Moderate customer reviews."],
  ["reviews.write", "Publish or reject customer reviews."],
  ["notifications.read", "View notification delivery records."],
  ["appointments.read", "View appointment requests and email delivery status."],
  ["newsletter.read", "View newsletter subscribers and their consent status."],
  ["appointments.write", "Accept or reject appointments and retry appointment emails."],
  ["notifications.write", "Send and manage notifications."],
  ["dashboard.read", "View dashboard and sales analytics."],
  ["banners.read", "View banner configuration."],
  ["banners.write", "Manage storefront banners."],
  ["settings.read", "View store configuration."],
  ["settings.write", "Update store configuration."],
  ["access.manage", "Manage staff roles and permissions."],
] as const;

async function seed() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The sample seed is disabled in production.");
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    throw new Error(
      "Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in the database environment.",
    );
  }

  if (adminPassword.length < 12) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters.");
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      firstName: "Store",
      lastName: "Admin",
      passwordHash,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      deletedAt: null,
    },
    create: {
      email: adminEmail,
      firstName: "Store",
      lastName: "Admin",
      passwordHash,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
    },
  });

  const adminRole = await prisma.role.upsert({
    where: { key: "ADMIN" },
    update: { name: "Administrator", isSystem: true },
    create: {
      key: "ADMIN",
      name: "Administrator",
      description: "Local development administrator.",
      isSystem: true,
    },
  });

  for (const [key, description] of permissions) {
    const permission = await prisma.permission.upsert({
      where: { key },
      update: { description },
      create: { key, description },
    });

    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRole.id,
          permissionId: permission.id,
        },
      },
      update: {},
      create: {
        roleId: adminRole.id,
        permissionId: permission.id,
      },
    });
  }

  await prisma.userRole.upsert({
    where: {
      userId_roleId: {
        userId: admin.id,
        roleId: adminRole.id,
      },
    },
    update: {},
    create: {
      userId: admin.id,
      roleId: adminRole.id,
    },
  });

  const categoryBySlug = new Map<string, { id: string }>();

  for (const categorySeed of categories) {
    const category = await prisma.category.upsert({
      where: { slug: categorySeed.slug },
      update: {
        name: categorySeed.name,
        description: categorySeed.description,
        isActive: true,
        deletedAt: null,
      },
      create: categorySeed,
    });
    categoryBySlug.set(category.slug, category);
  }

  const brand = await prisma.brand.upsert({
    where: { slug: "sheetal" },
    update: { name: "Sheetal", isActive: true, deletedAt: null },
    create: {
      name: "Sheetal",
      slug: "sheetal",
      description: "Thoughtful pieces for everyday living.",
    },
  });

  const location = await prisma.inventoryLocation.upsert({
    where: { code: "MAIN" },
    update: { name: "Main location", isActive: true },
    create: { code: "MAIN", name: "Main location" },
  });

  for (const productSeed of productSeeds) {
    const category = categoryBySlug.get(productSeed.categorySlug);
    if (!category) {
      throw new Error(`Missing seeded category: ${productSeed.categorySlug}`);
    }

    const productId = randomUUID();
    const base = productNameUrlBase(productSeed.name);
    const existingUrl = base
      ? await prisma.product.findUnique({ where: { urlSlug: base }, select: { id: true } })
      : null;
    const product = await prisma.product.upsert({
      where: { slug: productSeed.slug },
      update: {
        brandId: brand.id,
        name: productSeed.name,
        description: productSeed.description,
        status: ProductStatus.ACTIVE,
        price: new Prisma.Decimal(productSeed.price),
        compareAtPrice: productSeed.compareAtPrice
          ? new Prisma.Decimal(productSeed.compareAtPrice)
          : null,
        currency: "INR",
        deletedAt: null,
      },
      create: {
        id: productId,
        brandId: brand.id,
        name: productSeed.name,
        slug: productSeed.slug,
        urlSlug: productUrlSlug(base, productId, Boolean(existingUrl)),
        description: productSeed.description,
        status: ProductStatus.ACTIVE,
        price: new Prisma.Decimal(productSeed.price),
        compareAtPrice: productSeed.compareAtPrice
          ? new Prisma.Decimal(productSeed.compareAtPrice)
          : null,
        currency: "INR",
        publishedAt: new Date(),
      },
    });

    await prisma.productCategory.upsert({
      where: {
        productId_categoryId: {
          productId: product.id,
          categoryId: category.id,
        },
      },
      update: {},
      create: {
        productId: product.id,
        categoryId: category.id,
      },
    });

    const attributeIds = new Map<string, string>();
    for (const attributeSeed of productSeed.attributes) {
      const attribute = await prisma.productAttribute.upsert({
        where: {
          productId_key: {
            productId: product.id,
            key: attributeSeed.key,
          },
        },
        update: {
          name: attributeSeed.name,
          isVariantOption: true,
        },
        create: {
          productId: product.id,
          key: attributeSeed.key,
          name: attributeSeed.name,
          isVariantOption: true,
        },
      });
      attributeIds.set(attribute.key, attribute.id);
    }

    for (const variantSeed of productSeed.variants) {
      const variant = await prisma.productVariant.upsert({
        where: { sku: variantSeed.sku },
        update: {
          productId: product.id,
          name: variantSeed.name,
          isActive: true,
          deletedAt: null,
        },
        create: {
          productId: product.id,
          sku: variantSeed.sku,
          name: variantSeed.name,
        },
      });

      for (const [key, value] of Object.entries(variantSeed.values)) {
        const productAttributeId = attributeIds.get(key);
        if (!productAttributeId) {
          throw new Error(`Missing attribute "${key}" for product "${product.slug}".`);
        }

        await prisma.attributeValue.upsert({
          where: {
            productAttributeId_variantId: {
              productAttributeId,
              variantId: variant.id,
            },
          },
          update: { value },
          create: {
            productId: product.id,
            productAttributeId,
            variantId: variant.id,
            value,
          },
        });
      }

      await prisma.inventory.upsert({
        where: {
          variantId_locationId: {
            variantId: variant.id,
            locationId: location.id,
          },
        },
        update: {},
        create: {
          variantId: variant.id,
          locationId: location.id,
          quantityOnHand: variantSeed.quantity,
        },
      });
    }
  }

  console.info("Sample categories, products, inventory, and admin user seeded.");
}

seed()
  .catch((error: unknown) => {
    console.error("Database seed failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
