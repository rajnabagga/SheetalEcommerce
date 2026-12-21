import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, hasAllPermissions, requirePermission } from "../../middleware/auth.js";
import { calculateCharges, chargesSettingKey, chargesSettings } from "../checkout/charges.js";
import { globalGstRate, gstSettingKey, includedGst } from "../checkout/gst.js";
import { reserveOrderStock } from "./order-inventory.js";
import { calculateCouponDiscount } from "../coupons/coupon-pricing.js";

export const manualOrdersRouter = Router();
manualOrdersRouter.use(authenticate, requirePermission("orders.write"));

const addressSchema = z.object({
  recipientName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(6).max(32),
  addressLine1: z.string().trim().min(1).max(255),
  addressLine2: z.string().trim().max(255),
  locality: z.string().trim().max(120),
  city: z.string().trim().min(1).max(120),
  region: z.string().trim().min(1).max(120),
  postalCode: z.string().trim().min(1).max(24),
  countryCode: z.literal("IN"),
}).strict();
const itemsSchema = z.array(z.object({
  variantId: z.string().uuid(),
  quantity: z.number().int().min(1).max(100),
}).strict()).min(1).max(50).refine(
  (items) => new Set(items.map((item) => item.variantId)).size === items.length,
  "Each variant may only be added once.",
);
const quoteSchema = z.object({
  items: itemsSchema,
  paymentMethod: z.enum(["COD", "MANUAL"]),
  customerId: z.string().uuid().nullable().optional(),
  couponCode: z.string().trim().min(1).max(80).nullable().optional(),
}).strict();
const createSchema = quoteSchema.extend({
  customerId: z.string().uuid().nullable(),
  email: z.string().trim().email().max(320),
  address: addressSchema,
  paymentReference: z.string().trim().max(120),
  customerNote: z.string().trim().max(1000),
  quoteFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  idempotencyKey: z.string().uuid(),
}).strict().refine(
  (value) => value.paymentMethod !== "MANUAL" || value.paymentReference.length > 0,
  { path: ["paymentReference"], message: "Enter the prepaid payment reference." },
).refine(
  (value) => value.paymentMethod !== "COD" || value.paymentReference.length === 0,
  { path: ["paymentReference"], message: "COD orders cannot have a prepaid payment reference." },
);
type QuoteInput = z.infer<typeof quoteSchema>;

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

async function buildQuote(transaction: Prisma.TransactionClient, input: QuoteInput) {
  const [variants, gstSetting, chargeSetting] = await Promise.all([
    transaction.productVariant.findMany({
      where: {
        id: { in: input.items.map((item) => item.variantId) },
        isActive: true,
        deletedAt: null,
        product: { status: "ACTIVE", deletedAt: null },
      },
      include: {
        product: { include: { categories: {
          where: { category: { isActive: true, deletedAt: null } },
          include: { category: { select: { gstRate: true } } },
        } } },
        attributeValues: { orderBy: { id: "asc" }, include: { productAttribute: { select: { name: true, key: true } } } },
        inventory: { where: { location: { isActive: true } } },
      },
    }),
    transaction.storeSetting.findUnique({ where: { key: gstSettingKey }, select: { value: true } }),
    transaction.storeSetting.findUnique({ where: { key: chargesSettingKey }, select: { value: true } }),
  ]);
  const defaultGst = globalGstRate(gstSetting?.value);
  let subtotal = new Prisma.Decimal(0);
  let taxTotal = new Prisma.Decimal(0);
  const lines = input.items.map((item) => {
    const variant = variants.find((entry) => entry.id === item.variantId);
    if (!variant) throw new HttpError(409, "PRODUCT_UNAVAILABLE", "A selected product is no longer available.");
    const available = variant.inventory.reduce((sum, stock) => sum + stock.quantityOnHand - stock.quantityReserved, 0);
    if (available < item.quantity) throw new HttpError(409, "INSUFFICIENT_STOCK", `Not enough stock for ${variant.product.name} (${variant.name}).`);
    const unitPrice = variant.priceOverride ?? variant.product.price;
    const lineTotal = unitPrice.mul(item.quantity);
    const taxAmount = includedGst(lineTotal, variant.product.categories.map(({ category }) => category.gstRate), defaultGst);
    subtotal = subtotal.add(lineTotal);
    taxTotal = taxTotal.add(taxAmount);
    return {
      productId: variant.productId, variantId: variant.id,
      productName: variant.product.name, variantName: variant.name, sku: variant.sku,
      quantity: item.quantity, unitPrice, lineTotal, taxAmount,
      attributes: variant.attributeValues.map((attribute) => ({
        key: attribute.productAttribute.key, name: attribute.productAttribute.name, value: attribute.value,
      })),
      categoryIds: variant.product.categories.map(({ categoryId }) => categoryId),
    };
  });
  let coupon: Awaited<ReturnType<typeof transaction.coupon.findFirst>> = null;
  let discount = new Prisma.Decimal(0);
  if (input.couponCode) {
    const now = new Date();
    coupon = await transaction.coupon.findFirst({
      where: {
        code: input.couponCode.toUpperCase(),
        isActive: true,
        deletedAt: null,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
    });
    if (!coupon) throw new HttpError(400, "COUPON_NOT_APPLICABLE", "This coupon is not currently available.");
    if (coupon.perUserLimit !== null && !input.customerId) {
      throw new HttpError(400, "COUPON_CUSTOMER_REQUIRED", "Select an existing customer to use this coupon.");
    }
    const [totalUses, customerUses] = await Promise.all([
      transaction.couponRedemption.count({ where: { couponId: coupon.id, status: { in: ["RESERVED", "APPLIED"] } } }),
      input.customerId
        ? transaction.couponRedemption.count({ where: { couponId: coupon.id, userId: input.customerId, status: { in: ["RESERVED", "APPLIED"] } } })
        : Promise.resolve(0),
    ]);
    if ((coupon.totalLimit !== null && totalUses >= coupon.totalLimit) ||
        (coupon.perUserLimit !== null && customerUses >= coupon.perUserLimit)) {
      throw new HttpError(409, "COUPON_LIMIT_REACHED", "The coupon usage limit has been reached.");
    }
    discount = calculateCouponDiscount(coupon, lines, input.paymentMethod === "COD" ? "COD" : "RAZORPAY");
  }
  const settings = chargesSettings(chargeSetting?.value);
  const charges = calculateCharges(settings, subtotal.sub(discount));
  const codFee = new Prisma.Decimal(input.paymentMethod === "COD" ? settings.codFee : "0");
  const total = subtotal.sub(discount).add(charges.shippingFee).add(charges.platformFee).add(codFee);
  const fingerprint = hash({
    paymentMethod: input.paymentMethod,
    lines: lines.map((line) => [line.variantId, line.productName, line.variantName, line.sku, line.attributes, line.quantity, line.unitPrice.toFixed(2), line.taxAmount.toFixed(2)]),
    shipping: charges.shippingFee.toFixed(2), platform: charges.platformFee.toFixed(2), cod: codFee.toFixed(2),
    coupon: coupon ? [coupon.id, coupon.code, discount.toFixed(2)] : null,
  });
  return { lines, subtotal, taxTotal, charges, codFee, total, fingerprint, coupon, discount };
}

manualOrdersRouter.get("/customers", requirePermission("customers.read"), asyncHandler(async (request, response) => {
  const q = z.string().trim().min(2).max(120).parse(request.query.q);
  const data = await prisma.user.findMany({
    where: {
      status: "ACTIVE", deletedAt: null, roles: { some: { role: { key: "CUSTOMER" } } },
      OR: [{ email: { contains: q, mode: "insensitive" } }, { firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }],
    },
    select: { id: true, email: true, firstName: true, lastName: true },
    orderBy: [{ firstName: "asc" }, { id: "asc" }], take: 20,
  });
  response.json({ data });
}));

manualOrdersRouter.get("/products", asyncHandler(async (request, response) => {
  const q = z.string().trim().max(120).optional().parse(request.query.q);
  if (q && q.length < 2) throw new HttpError(400, "INVALID_SEARCH", "Enter at least two characters to search products.");
  const variants = await prisma.productVariant.findMany({
    where: {
      isActive: true, deletedAt: null, product: { status: "ACTIVE", deletedAt: null },
      ...(q ? { OR: [{ sku: { contains: q, mode: "insensitive" as const } }, { product: { name: { contains: q, mode: "insensitive" as const } } }] } : {}),
    },
    select: { id: true, name: true, sku: true, priceOverride: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { url: true } },
      product: { select: { name: true, price: true, images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { url: true } } } },
      inventory: { where: { location: { isActive: true } }, select: { quantityOnHand: true, quantityReserved: true } } },
    orderBy: [{ product: { name: "asc" } }, { name: "asc" }, { id: "asc" }], take: 30,
  });
  response.json({ data: variants.map((variant) => ({
    id: variant.id, name: variant.name, sku: variant.sku, productName: variant.product.name,
    price: variant.priceOverride ?? variant.product.price,
    imageUrl: variant.images[0]?.url ?? variant.product.images[0]?.url ?? null,
    available: variant.inventory.reduce((sum, row) => sum + row.quantityOnHand - row.quantityReserved, 0),
  })) });
}));

manualOrdersRouter.post("/quote", asyncHandler(async (request, response) => {
  const input = quoteSchema.parse(request.body);
  if (input.customerId && !hasAllPermissions(request.auth!.permissions, ["customers.read"])) {
    throw new HttpError(403, "FORBIDDEN", "Customer read permission is required to attach an account.");
  }
  const quote = await prisma.$transaction((transaction) => buildQuote(transaction, input), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  response.json({ data: {
    lines: quote.lines.map((line) => ({ variantId: line.variantId, productName: line.productName, variantName: line.variantName, quantity: line.quantity, unitPrice: line.unitPrice, lineTotal: line.lineTotal })),
    subtotal: quote.subtotal, tax: quote.taxTotal, shipping: quote.charges.shippingFee,
    platform: quote.charges.platformFee, cod: quote.codFee, total: quote.total,
    discount: quote.discount, couponCode: quote.coupon?.code ?? null, fingerprint: quote.fingerprint,
  } });
}));

manualOrdersRouter.post("/", asyncHandler(async (request, response) => {
  const input = createSchema.parse(request.body);
  const actorId = request.auth!.userId;
  if (input.paymentMethod === "MANUAL" && !hasAllPermissions(request.auth!.permissions, ["payments.record"])) {
    throw new HttpError(403, "FORBIDDEN", "Payment recording permission is required for prepaid orders.");
  }
  if (input.customerId && !hasAllPermissions(request.auth!.permissions, ["customers.read"])) {
    throw new HttpError(403, "FORBIDDEN", "Customer read permission is required to attach an account.");
  }
  const key = `manual:${hash([actorId, input.idempotencyKey])}`;
  const requestHash = hash(input);
  const note = `Manual order created; request ${requestHash}.`;
  const order = await prisma.$transaction(async (transaction) => {
    const existing = await transaction.order.findUnique({
      where: { idempotencyKey: key },
      include: { statusHistory: { where: { actorUserId: actorId, note }, select: { id: true } }, items: true, payments: true },
    });
    if (existing) {
      if (!existing.statusHistory.length) throw new HttpError(409, "IDEMPOTENCY_CONFLICT", "This request key was already used for a different order.");
      return existing;
    }
    if (input.customerId) {
      const customer = await transaction.user.findFirst({
        where: { id: input.customerId, status: "ACTIVE", deletedAt: null, roles: { some: { role: { key: "CUSTOMER" } } } },
        select: { id: true },
      });
      if (!customer) throw new HttpError(409, "CUSTOMER_UNAVAILABLE", "The selected customer is no longer available.");
    }
    const quote = await buildQuote(transaction, input);
    if (quote.fingerprint !== input.quoteFingerprint) throw new HttpError(409, "QUOTE_CHANGED", "Prices or charges changed. Review the updated quote before placing the order.");
    const orderNumber = `ST-${new Date().getFullYear()}-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
    const created = await transaction.order.create({
      data: {
        orderNumber, userId: input.customerId, email: input.email,
        status: "CONFIRMED", currency: "INR", itemsSubtotal: quote.subtotal,
        couponId: quote.coupon?.id, couponCodeSnapshot: quote.coupon?.code,
        discountTotal: quote.discount,
        shippingTotal: quote.charges.shippingFee, platformTotal: quote.charges.platformFee,
        codTotal: quote.codFee, taxTotal: quote.taxTotal, grandTotal: quote.total,
        checkoutProvider: input.paymentMethod, shippingAddressSnapshot: input.address,
        billingAddressSnapshot: input.address, customerNote: input.customerNote || null,
        idempotencyKey: key, placedAt: new Date(),
        items: { create: quote.lines.map((line) => ({
          productId: line.productId, variantId: line.variantId, productNameSnapshot: line.productName,
          variantNameSnapshot: line.variantName, skuSnapshot: line.sku, attributesSnapshot: line.attributes,
          quantity: line.quantity, unitPrice: line.unitPrice, lineTotal: line.lineTotal, taxAmount: line.taxAmount,
        })) },
        payments: { create: {
          provider: input.paymentMethod, status: input.paymentMethod === "COD" ? "PENDING" : "CAPTURED",
          amount: quote.total, currency: "INR",
          ...(input.paymentMethod === "MANUAL" ? { providerPaymentId: `manual:${input.paymentReference}` } : {}),
        } },
        statusHistory: { create: { actorUserId: actorId, status: "CONFIRMED", note } },
      },
      include: { items: true, payments: true },
    });
    await reserveOrderStock(transaction, created.id, orderNumber, actorId, quote.lines);
    if (quote.coupon) {
      await transaction.couponRedemption.create({
        data: { couponId: quote.coupon.id, orderId: created.id, userId: input.customerId, status: "APPLIED", amount: quote.discount },
      });
    }
    return created;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  response.status(201).json({ data: order });
}));
