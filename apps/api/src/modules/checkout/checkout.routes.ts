import { randomUUID } from "node:crypto";
import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { calculateCouponDiscount } from "../coupons/coupon-pricing.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middleware/auth.js";
import { globalGstRate, gstSettingKey, includedGst } from "./gst.js";
import { calculateCharges, chargesSettingKey, chargesSettings } from "./charges.js";
import { reserveOrderStock } from "../orders/order-inventory.js";

export const checkoutRouter = Router();
checkoutRouter.use(authenticate);

const checkoutSchema = z.object({
  shippingAddressId: z.string().uuid(),
  billingAddressId: z.string().uuid().optional(),
  contactEmail: z.email().max(320).optional(),
  couponCode: z.string().trim().min(1).max(80).optional(),
  customerNote: z.string().trim().max(1000).optional(),
  idempotencyKey: z.string().trim().min(16).max(128),
  cartSessionId: z.string().uuid().optional(),
  paymentMethod: z.enum(["RAZORPAY", "COD"]).optional(),
  expectedCodFee: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).optional(),
});

checkoutRouter.post(
  "/",
  asyncHandler(async (request, response) => {
    const input = checkoutSchema.parse(request.body);
    const userId = request.auth!.userId;
    const existing = await prisma.order.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { items: true, payments: true },
    });
    if (existing) {
      if (existing.userId !== userId) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "The idempotency key is already in use.",
        );
      }
      if (existing.checkoutProvider !== (input.paymentMethod ?? null)) {
        throw new HttpError(409, "IDEMPOTENCY_CONFLICT", "The order was started with a different payment method.");
      }
      response.json({ data: existing });
      return;
    }
    const contactEmail = input.contactEmail ?? request.auth!.email;
    if (!contactEmail) {
      throw new HttpError(
        400,
        "CONTACT_EMAIL_REQUIRED",
        "Enter a contact email for delivery.",
      );
    }

    const result = await prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))::text`;
        if (input.cartSessionId) {
          await transaction.$executeRaw`
            INSERT INTO "abandoned_cart_consumed_sessions" ("user_id", "session_id")
            VALUES (${userId}::uuid, ${input.cartSessionId}::uuid)
            ON CONFLICT DO NOTHING
          `;
        }
        const addresses = await transaction.address.findMany({
          where: {
            id: {
              in: [
                input.shippingAddressId,
                ...(input.billingAddressId ? [input.billingAddressId] : []),
              ],
            },
            userId,
            deletedAt: null,
          },
        });
        const shippingAddress = addresses.find(
          (address) => address.id === input.shippingAddressId,
        );
        const billingAddress = input.billingAddressId
          ? addresses.find((address) => address.id === input.billingAddressId)
          : shippingAddress;
        if (!shippingAddress || !billingAddress) {
          throw new HttpError(
            400,
            "INVALID_ADDRESS",
            "Shipping and billing addresses must belong to your account.",
          );
        }

        const cart = await transaction.cart.findFirst({
          where: { userId, status: "ACTIVE" },
          include: {
            items: {
              include: {
                variant: {
                  include: {
                    product: {
                      include: {
                        categories: {
                          where: { category: { isActive: true, deletedAt: null } },
                          include: { category: { select: { gstRate: true } } },
                        },
                      },
                    },
                    attributeValues: {
                      include: {
                        productAttribute: { select: { name: true, key: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        });
        if (!cart?.items.length) {
          throw new HttpError(
            409,
            "CART_EMPTY",
            "Add products to your cart before checking out.",
          );
        }

        const gstSetting = await transaction.storeSetting.findUnique({
          where: { key: gstSettingKey },
          select: { value: true },
        });
        const defaultGst = globalGstRate(gstSetting?.value);
        let subtotal = new Prisma.Decimal(0);
        let taxTotal = new Prisma.Decimal(0);
        const orderLines = cart.items.map((item) => {
          if (
            !item.variant.isActive ||
            item.variant.deletedAt ||
            item.variant.product.status !== "ACTIVE" ||
            item.variant.product.deletedAt
          ) {
            throw new HttpError(
              409,
              "PRODUCT_UNAVAILABLE",
              "A cart product is no longer available.",
            );
          }
          const unitPrice = item.variant.priceOverride ?? item.variant.product.price;
          const lineTotal = unitPrice.mul(item.quantity);
          subtotal = subtotal.add(lineTotal);
          const taxAmount = includedGst(
            lineTotal,
            item.variant.product.categories.map(({ category }) => category.gstRate),
            defaultGst,
          );
          taxTotal = taxTotal.add(taxAmount);
          return {
            variantId: item.variant.id,
            productId: item.variant.productId,
            productName: item.variant.product.name,
            variantName: item.variant.name,
            sku: item.variant.sku,
            quantity: item.quantity,
            unitPrice,
            lineTotal,
            taxAmount,
            attributes: item.variant.attributeValues.map((attribute) => ({
              key: attribute.productAttribute.key,
              name: attribute.productAttribute.name,
              value: attribute.value,
            })),
          };
        });

        let coupon: {
          id: string;
          code: string;
          type: "PERCENTAGE" | "FIXED_AMOUNT" | "BUY_ONE_GET_ONE";
          value: Prisma.Decimal;
          maximumDiscount: Prisma.Decimal | null;
          minimumSubtotal: Prisma.Decimal | null;
          scope: "ALL" | "CATEGORY";
          categoryIds: string[];
          paymentMode: "BOTH" | "PREPAID" | "COD";
          startsAt: Date | null;
          endsAt: Date | null;
          totalLimit: number | null;
          perUserLimit: number | null;
        } | null = null;
        let discount = new Prisma.Decimal(0);
        if (input.couponCode) {
          coupon = await transaction.coupon.findFirst({
            where: {
              code: input.couponCode.toUpperCase(),
              isActive: true,
              deletedAt: null,
            },
            select: {
              id: true,
              code: true,
              type: true,
              value: true,
              maximumDiscount: true,
              minimumSubtotal: true,
              scope: true,
              categoryIds: true,
              paymentMode: true,
              startsAt: true,
              endsAt: true,
              totalLimit: true,
              perUserLimit: true,
            },
          });
          const now = new Date();
          if (
            !coupon ||
            (coupon.startsAt && coupon.startsAt > now) ||
            (coupon.endsAt && coupon.endsAt < now) ||
            (coupon.minimumSubtotal && subtotal.lessThan(coupon.minimumSubtotal))
          ) {
            throw new HttpError(
              400,
              "COUPON_NOT_APPLICABLE",
              "The coupon is invalid or does not apply to this cart.",
            );
          }
          const [totalUses, userUses] = await Promise.all([
            transaction.couponRedemption.count({
              where: { couponId: coupon.id, status: { in: ["RESERVED", "APPLIED"] } },
            }),
            transaction.couponRedemption.count({
              where: {
                couponId: coupon.id,
                userId,
                status: { in: ["RESERVED", "APPLIED"] },
              },
            }),
          ]);
          if (
            (coupon.totalLimit !== null && totalUses >= coupon.totalLimit) ||
            (coupon.perUserLimit !== null && userUses >= coupon.perUserLimit)
          ) {
            throw new HttpError(
              409,
              "COUPON_LIMIT_REACHED",
              "The coupon usage limit has been reached.",
            );
          }
          discount = calculateCouponDiscount(
            coupon,
            cart.items.map((item) => ({
              unitPrice: item.variant.priceOverride ?? item.variant.product.price,
              quantity: item.quantity,
              categoryIds: item.variant.product.categories.map(
                (entry) => entry.categoryId,
              ),
            })),
            input.paymentMethod,
          );
        }

        const chargeSetting = await transaction.storeSetting.findUnique({
          where: { key: chargesSettingKey },
          select: { value: true },
        });
        const settings = chargesSettings(chargeSetting?.value);
        const charges = calculateCharges(settings, subtotal.sub(discount));
        const codFee = new Prisma.Decimal(input.paymentMethod === "COD" ? settings.codFee : "0");
        if (input.paymentMethod === "COD" && input.expectedCodFee !== undefined &&
            !codFee.equals(new Prisma.Decimal(input.expectedCodFee))) {
          throw new HttpError(409, "COD_FEE_CHANGED", "The cash on delivery charge has changed. Please review the updated charge.");
        }
        const orderNumber = `ST-${new Date().getFullYear()}-${randomUUID()
          .replaceAll("-", "")
          .slice(0, 12)
          .toUpperCase()}`;
        const order = await transaction.order.create({
          data: {
            orderNumber,
            userId,
            couponId: coupon?.id,
            shippingAddressId: shippingAddress.id,
            billingAddressId: billingAddress.id,
            email: contactEmail,
            status: "PENDING",
            currency: cart.currency,
            itemsSubtotal: subtotal,
            discountTotal: discount,
            shippingTotal: charges.shippingFee,
            platformTotal: charges.platformFee,
            codTotal: codFee,
            checkoutProvider: input.paymentMethod,
            taxTotal,
            grandTotal: subtotal.sub(discount).add(charges.shippingFee).add(charges.platformFee).add(codFee),
            couponCodeSnapshot: coupon?.code,
            shippingAddressSnapshot: {
              recipientName: shippingAddress.recipientName,
              phone: shippingAddress.phone,
              addressLine1: shippingAddress.addressLine1,
              addressLine2: shippingAddress.addressLine2,
              locality: shippingAddress.locality,
              city: shippingAddress.city,
              region: shippingAddress.region,
              postalCode: shippingAddress.postalCode,
              countryCode: shippingAddress.countryCode,
            },
            billingAddressSnapshot: {
              recipientName: billingAddress.recipientName,
              phone: billingAddress.phone,
              addressLine1: billingAddress.addressLine1,
              addressLine2: billingAddress.addressLine2,
              locality: billingAddress.locality,
              city: billingAddress.city,
              region: billingAddress.region,
              postalCode: billingAddress.postalCode,
              countryCode: billingAddress.countryCode,
            },
            customerNote: input.customerNote,
            idempotencyKey: input.idempotencyKey,
            placedAt: new Date(),
            items: {
              create: orderLines.map((line) => ({
                productId: line.productId,
                variantId: line.variantId,
                productNameSnapshot: line.productName,
                variantNameSnapshot: line.variantName,
                skuSnapshot: line.sku,
                attributesSnapshot: line.attributes,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                lineTotal: line.lineTotal,
                taxAmount: line.taxAmount,
              })),
            },
            statusHistory: {
              create: {
                actorUserId: userId,
                status: "PENDING",
                note: "Checkout completed.",
              },
            },
          },
          include: { items: true },
        });

        await reserveOrderStock(transaction, order.id, orderNumber, userId, orderLines);

        if (coupon) {
          await transaction.couponRedemption.create({
            data: {
              couponId: coupon.id,
              orderId: order.id,
              userId,
              status: "RESERVED",
              amount: discount,
            },
          });
        }
        await transaction.cart.update({
          where: { id: cart.id },
          data: { status: "CONVERTED" },
        });
        await transaction.$executeRaw`
          UPDATE "abandoned_cart_snapshots"
          SET "items" = '[]'::jsonb, "consumed_revision" = "client_revision",
              "revision" = "revision" + 1, "changed_at" = CURRENT_TIMESTAMP
          WHERE "user_id" = ${userId}::uuid
        `;
        return order;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    response.status(201).json({ data: result });
  }),
);
