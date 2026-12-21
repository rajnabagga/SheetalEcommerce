import { Router, type RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { calculateCouponDiscount, couponWindowStatus } from "./coupon-pricing.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const couponsRouter = Router();

const couponBase = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, dashes and underscores only.")
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().max(180).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  type: z.enum(["PERCENTAGE", "FIXED_AMOUNT", "BUY_ONE_GET_ONE"]),
  value: z.number().positive().optional(),
  scope: z.enum(["ALL", "CATEGORY"]).optional(),
  categoryIds: z.array(z.string().uuid()).max(100).optional(),
  paymentMode: z.enum(["BOTH", "PREPAID", "COD"]).optional(),
  minimumSubtotal: z.number().nonnegative().nullable().optional(),
  maximumDiscount: z.number().positive().nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  totalLimit: z.number().int().positive().nullable().optional(),
  perUserLimit: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

const couponSchema = couponBase
  .refine((value) => value.type !== "PERCENTAGE" || (value.value ?? 0) <= 100, {
    path: ["value"],
    message: "Percentage coupons cannot exceed 100.",
  })
  .refine(
    (value) => value.scope !== "CATEGORY" || (value.categoryIds?.length ?? 0) > 0,
    {
      path: ["categoryIds"],
      message: "Choose at least one category.",
    },
  )
  .refine(
    (value) => !value.startsAt || !value.endsAt || value.startsAt <= value.endsAt,
    { path: ["endsAt"], message: "endsAt must be on or after startsAt." },
  );

const usageStatuses = ["RESERVED", "APPLIED"] as const;

// Offers are visible to guests too; checkout still requires sign-in and re-validates.
const optionalAuthenticate: RequestHandler = (request, response, next) => {
  void authenticate(request, response, (error?: unknown) => {
    if (error && !(error instanceof HttpError && error.status === 401)) {
      next(error);
      return;
    }
    next();
  });
};

const liveCouponWhere = (now: Date): Prisma.CouponWhereInput => ({
  isActive: true,
  AND: [
    { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
    { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
  ],
});

const uuidPattern = z.string().uuid();

const cartItemsSchema = z
  .array(
    z.object({
      productId: z.string().trim().min(1).max(200),
      variantId: uuidPattern.optional().catch(undefined),
      quantity: z.number().int().positive().max(100),
    }),
  )
  .min(1)
  .max(100);

// The storefront may identify a product by id or by slug.
const productRefWhere = (ref: string): Prisma.ProductVariantWhereInput =>
  uuidPattern.safeParse(ref).success
    ? { productId: ref }
    : { product: { slug: ref } };

async function loadCouponLines(items: z.infer<typeof cartItemsSchema>) {
  const variants = await prisma.productVariant.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      product: { status: "ACTIVE", deletedAt: null },
      OR: items.map((item) =>
        item.variantId ? { id: item.variantId } : productRefWhere(item.productId),
      ),
    },
    include: { product: { include: { categories: true } } },
  });
  const lines = items.flatMap((item) => {
    const variant = variants.find((candidate) =>
      item.variantId
        ? candidate.id === item.variantId
        : candidate.productId === item.productId ||
          candidate.product.slug === item.productId,
    );
    if (!variant) return [];
    return [
      {
        unitPrice: variant.priceOverride ?? variant.product.price,
        quantity: item.quantity,
        categoryIds: variant.product.categories.map((entry) => entry.categoryId),
      },
    ];
  });
  if (!lines.length) {
    throw new HttpError(409, "CART_EMPTY", "Your cart is empty.");
  }
  return lines;
}

async function usageFor(couponIds: string[], userId?: string) {
  const [total, mine] = await Promise.all([
    prisma.couponRedemption.groupBy({
      by: ["couponId"],
      where: { couponId: { in: couponIds }, status: { in: [...usageStatuses] } },
      _count: { _all: true },
    }),
    userId
      ? prisma.couponRedemption.groupBy({
          by: ["couponId"],
          where: {
            couponId: { in: couponIds },
            userId,
            status: { in: [...usageStatuses] },
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);
  return {
    total: new Map(total.map((row) => [row.couponId, row._count._all])),
    mine: new Map(mine.map((row) => [row.couponId, row._count._all])),
  };
}

couponsRouter.post(
  "/available",
  optionalAuthenticate,
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        paymentMethod: z.enum(["RAZORPAY", "COD"]).optional(),
        items: cartItemsSchema,
      })
      .parse(request.body);
    const lines = await loadCouponLines(input.items);
    const coupons = await prisma.coupon.findMany({
      where: { deletedAt: null, ...liveCouponWhere(new Date()) },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const usage = await usageFor(
      coupons.map((coupon) => coupon.id),
      request.auth?.userId,
    );
    const data = coupons
      .filter(
        (coupon) =>
          (coupon.totalLimit === null ||
            (usage.total.get(coupon.id) ?? 0) < coupon.totalLimit) &&
          (coupon.perUserLimit === null ||
            (usage.mine.get(coupon.id) ?? 0) < coupon.perUserLimit),
      )
      .map((coupon) => {
        const requirements: string[] = [];
        if (coupon.type === "BUY_ONE_GET_ONE") {
          requirements.push("Requires at least 2 items in cart");
        }
        if (coupon.minimumSubtotal) {
          requirements.push(`Min. purchase: ₹${coupon.minimumSubtotal.toString()}`);
        }
        if (coupon.paymentMode !== "BOTH") {
          requirements.push(
            coupon.paymentMode === "PREPAID"
              ? "Valid on prepaid orders only"
              : "Valid on cash on delivery only",
          );
        }
        let amount: Prisma.Decimal | null = null;
        let hint: string | null = null;
        try {
          amount = calculateCouponDiscount(coupon, lines, input.paymentMethod);
        } catch (error) {
          hint = error instanceof HttpError ? error.message : "Not applicable.";
          if (coupon.type === "BUY_ONE_GET_ONE" && hint.includes("at least two")) {
            const units = lines
              .filter(
                (line) =>
                  coupon.scope === "ALL" ||
                  line.categoryIds.some((id) => coupon.categoryIds.includes(id)),
              )
              .reduce((sum, line) => sum + line.quantity, 0);
            if (units === 1) hint = "Add 1 more item to qualify";
          }
        }
        return {
          code: coupon.code,
          name: coupon.name,
          description: coupon.description,
          type: coupon.type,
          value: coupon.value,
          requirements,
          eligible: amount !== null,
          amount,
          hint,
        };
      })
      .sort(
        (a, b) =>
          Number(b.eligible) - Number(a.eligible) ||
          Number(b.amount ?? 0) - Number(a.amount ?? 0),
      );
    response.json({ data });
  }),
);

couponsRouter.post(
  "/validate",
  optionalAuthenticate,
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        code: z.string().trim().min(1).max(80),
        paymentMethod: z.enum(["RAZORPAY", "COD"]).optional(),
        items: cartItemsSchema,
      })
      .parse(request.body);
    const userId = request.auth?.userId;
    const coupon = await prisma.coupon.findFirst({
      where: {
        code: input.code.toUpperCase(),
        deletedAt: null,
        ...liveCouponWhere(new Date()),
      },
    });
    if (!coupon) {
      throw new HttpError(
        404,
        "COUPON_NOT_FOUND",
        "This coupon is not currently available.",
      );
    }
    const lines = await loadCouponLines(input.items);
    const amount = calculateCouponDiscount(coupon, lines, input.paymentMethod);
    const [totalUses, userUses] = await Promise.all([
      prisma.couponRedemption.count({
        where: { couponId: coupon.id, status: { in: [...usageStatuses] } },
      }),
      userId
        ? prisma.couponRedemption.count({
            where: { couponId: coupon.id, userId, status: { in: [...usageStatuses] } },
          })
        : Promise.resolve(0),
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
    response.json({
      data: {
        code: coupon.code,
        name: coupon.name,
        type: coupon.type,
        amount,
      },
    });
  }),
);

couponsRouter.get(
  "/",
  authenticate,
  requirePermission("promotions.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        q: z.string().trim().max(80).optional(),
        status: z.enum(["LIVE", "EXPIRED", "SCHEDULED", "INACTIVE"]).optional(),
      })
      .parse(request.query);
    const now = new Date();
    const liveWhere = liveCouponWhere(now);
    const statusWhere: Prisma.CouponWhereInput =
      query.status === "LIVE"
        ? liveWhere
        : query.status === "EXPIRED"
          ? { endsAt: { lt: now } }
          : query.status === "SCHEDULED"
            ? { isActive: true, startsAt: { gt: now } }
            : query.status === "INACTIVE"
              ? { isActive: false }
              : {};
    const where: Prisma.CouponWhereInput = {
      deletedAt: null,
      ...statusWhere,
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: "insensitive" } },
              { name: { contains: query.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [rows, total] = await prisma.$transaction([
      prisma.coupon.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: {
          _count: {
            select: {
              redemptions: { where: { status: { in: [...usageStatuses] } } },
            },
          },
        },
      }),
      prisma.coupon.count({ where }),
    ]);
    const data = rows.map(({ _count, ...coupon }) => ({
      ...coupon,
      usedCount: _count.redemptions,
      status: couponWindowStatus(coupon),
    }));
    sendPage(response, data, total, pagination);
  }),
);

couponsRouter.get(
  "/summary",
  authenticate,
  requirePermission("promotions.read"),
  asyncHandler(async (_request, response) => {
    const [total, active] = await Promise.all([
      prisma.coupon.count({ where: { deletedAt: null } }),
      prisma.coupon.count({
        where: { deletedAt: null, ...liveCouponWhere(new Date()) },
      }),
    ]);
    response.json({ data: { total, active } });
  }),
);

couponsRouter.post(
  "/",
  authenticate,
  requirePermission("promotions.write"),
  asyncHandler(async (request, response) => {
    const input = couponSchema.parse(request.body);
    const coupon = await prisma.coupon.create({
      data: {
        ...input,
        value: new Prisma.Decimal(input.value ?? 1),
        categoryIds: input.scope === "CATEGORY" ? (input.categoryIds ?? []) : [],
        minimumSubtotal:
          input.minimumSubtotal == null
            ? null
            : new Prisma.Decimal(input.minimumSubtotal),
        maximumDiscount:
          input.maximumDiscount == null
            ? null
            : new Prisma.Decimal(input.maximumDiscount),
      },
    });
    response.status(201).json({ data: coupon });
  }),
);

couponsRouter.patch(
  "/:id",
  authenticate,
  requirePermission("promotions.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = couponBase.partial().parse(request.body);
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one coupon field to update.",
      );
    }
    if (input.type === "PERCENTAGE" && input.value !== undefined && input.value > 100) {
      throw new HttpError(
        400,
        "INVALID_COUPON_VALUE",
        "Percentage coupons cannot exceed 100.",
      );
    }
    if (input.scope === "CATEGORY" && !input.categoryIds?.length) {
      throw new HttpError(400, "INVALID_COUPON_SCOPE", "Choose at least one category.");
    }
    if (input.startsAt && input.endsAt && input.startsAt > input.endsAt) {
      throw new HttpError(
        400,
        "INVALID_COUPON_DATES",
        "End date must be after start date.",
      );
    }
    const { value, minimumSubtotal, maximumDiscount, ...fields } = input;
    if (fields.scope === "ALL") fields.categoryIds = [];
    const coupon = await prisma.coupon.update({
      where: { id, deletedAt: null },
      data: {
        ...fields,
        ...(value === undefined ? {} : { value: new Prisma.Decimal(value) }),
        ...(minimumSubtotal === undefined
          ? {}
          : {
              minimumSubtotal:
                minimumSubtotal === null ? null : new Prisma.Decimal(minimumSubtotal),
            }),
        ...(maximumDiscount === undefined
          ? {}
          : {
              maximumDiscount:
                maximumDiscount === null ? null : new Prisma.Decimal(maximumDiscount),
            }),
      },
    });
    response.json({ data: coupon });
  }),
);

couponsRouter.delete(
  "/:id",
  authenticate,
  requirePermission("promotions.write"),
  asyncHandler(async (request, response) => {
    await prisma.coupon.update({
      where: { id: routeId(request), deletedAt: null },
      data: { deletedAt: new Date(), isActive: false },
    });
    response.status(204).end();
  }),
);
