import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { countLowStockInventory } from "../inventory/low-stock.js";

export const dashboardRouter = Router();
dashboardRouter.use(authenticate, requirePermission("dashboard.read"));

const dayMs = 24 * 60 * 60 * 1000;
const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value &&
    value >= "1970-01-01" && value <= "9998-12-31";
}, "Enter a valid date");
const rangeSchema = z.object({ from: dateString, to: dateString })
  .refine((value) => {
    const days = (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / dayMs;
    return days >= 0 && days < 366;
  }, { message: "Choose a range of up to 366 days", path: ["to"] });

dashboardRouter.get(
  "/analytics",
  asyncHandler(async (request, response) => {
    const { from, to } = rangeSchema.parse(request.query);
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(Date.parse(`${to}T00:00:00Z`) + dayMs);
    const days = (end.getTime() - start.getTime()) / dayMs;
    const previousStart = new Date(start.getTime() - days * dayMs);
    const canViewCustomers = request.auth!.permissions.includes("customers.read");
    const canViewOrders = request.auth!.permissions.includes("orders.read");
    const canViewProducts = request.auth!.permissions.includes("catalog.read");
    const canViewReviews = request.auth!.permissions.includes("reviews.read");
    const [orderRows, userRows, totalProducts, lowStockProducts, recentOrders, newUsers, topProducts, topReviews] = await Promise.all([
      prisma.$queryRaw<Array<{ day: string; revenue: Prisma.Decimal; orders: bigint; pending: bigint }>>`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
          COALESCE(SUM(grand_total) FILTER (WHERE status NOT IN ('PENDING', 'CANCELLED')), 0) AS revenue,
          COUNT(*)::bigint AS orders,
          COUNT(*) FILTER (WHERE status = 'PENDING')::bigint AS pending
        FROM orders
        WHERE created_at >= ${previousStart} AND created_at < ${end}
        GROUP BY 1 ORDER BY 1
      `,
      prisma.$queryRaw<Array<{ day: string; users: bigint }>>`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS users
        FROM users
        WHERE created_at >= ${previousStart} AND created_at < ${end}
          AND deleted_at IS NULL AND status = 'ACTIVE'
        GROUP BY 1 ORDER BY 1
      `,
      prisma.product.count({ where: { deletedAt: null, status: "ACTIVE" } }),
      countLowStockInventory(),
      prisma.order.findMany({
        where: { createdAt: { gte: start, lt: end } },
        take: 10,
        orderBy: { createdAt: "desc" },
        select: {
          id: true, orderNumber: true, status: true, grandTotal: true,
          ...(canViewOrders ? { shippingAddressSnapshot: true, user: { select: { firstName: true, lastName: true } } } : {}),
        },
      }),
      canViewCustomers ? prisma.user.findMany({
        where: { deletedAt: null, status: "ACTIVE", createdAt: { gte: start, lt: end } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 5,
        select: { id: true, firstName: true, lastName: true, createdAt: true },
      }) : Promise.resolve(null),
      prisma.$queryRaw<Array<{ id: string | null; name: string; image: string | null; units: bigint; revenue: Prisma.Decimal }>>`
        SELECT p.id, COALESCE(p.name, oi.product_name_snapshot) AS name,
          image.url AS image, SUM(oi.quantity)::bigint AS units,
          SUM(oi.line_total)::numeric AS revenue
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        LEFT JOIN products p ON p.id = oi.product_id
        LEFT JOIN LATERAL (
          SELECT url FROM product_images
          WHERE product_id = p.id
          ORDER BY is_primary DESC, sort_order ASC, id ASC LIMIT 1
        ) image ON true
        WHERE o.created_at >= ${start} AND o.created_at < ${end}
          AND o.status NOT IN ('PENDING', 'CANCELLED') AND oi.cancelled_at IS NULL
        GROUP BY p.id, COALESCE(p.name, oi.product_name_snapshot), image.url
        ORDER BY units DESC, name ASC, p.id ASC
        LIMIT 5
      `,
      canViewReviews ? prisma.review.findMany({
        where: { status: "PUBLISHED", deletedAt: null, createdAt: { gte: start, lt: end } },
        orderBy: [{ rating: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        take: 5,
        select: {
          id: true, rating: true, title: true, body: true,
          product: { select: { name: true } },
          user: { select: { firstName: true, ...(canViewCustomers ? { lastName: true } : {}) } },
        },
      }) : Promise.resolve(null),
    ]);
    const ordersByDay = new Map(orderRows.map((row) => [row.day, row]));
    const usersByDay = new Map(userRows.map((row) => [row.day, row]));
    const series = Array.from({ length: days * 2 }, (_, index) => {
      const day = new Date(previousStart.getTime() + index * dayMs).toISOString().slice(0, 10);
      const order = ordersByDay.get(day);
      return {
        day,
        revenue: order?.revenue ?? new Prisma.Decimal(0),
        orders: Number(order?.orders ?? 0),
        pending: Number(order?.pending ?? 0),
        users: Number(usersByDay.get(day)?.users ?? 0),
      };
    });
    const totals = (items: typeof series) => items.reduce(
      (sum, item) => ({
        revenue: sum.revenue.add(item.revenue),
        orders: sum.orders + item.orders,
        pending: sum.pending + item.pending,
        users: sum.users + item.users,
      }),
      { revenue: new Prisma.Decimal(0), orders: 0, pending: 0, users: 0 },
    );
    const orders = recentOrders.map((order) => {
      const { id, orderNumber, status, grandTotal } = order;
      if (!canViewOrders) return { id, orderNumber, status, grandTotal };
      const snapshot = "shippingAddressSnapshot" in order ? order.shippingAddressSnapshot : null;
      const recipient = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
        ? snapshot.recipientName : null;
      const user = "user" in order ? order.user : null;
      const name = typeof recipient === "string" && recipient.trim()
        ? recipient : [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "Guest customer";
      return { id, orderNumber, status, grandTotal, customerName: name };
    });
    response.json({
      data: {
        current: totals(series.slice(days)),
        previous: totals(series.slice(0, days)),
        series: series.slice(days),
        totalProducts,
        lowStockProducts,
        recentOrders: orders,
        newUsers,
        topProducts: topProducts.map((product) => ({ ...product, units: Number(product.units) })),
        topReviews: topReviews?.map((review) => ({
          id: review.id,
          rating: review.rating,
          title: review.title,
          body: review.body,
          productName: review.product?.name ?? null,
          reviewerName: [
            review.user?.firstName,
            review.user && "lastName" in review.user ? review.user.lastName : null,
          ].filter(Boolean).join(" ") || "Customer",
        })) ?? null,
        permissions: { canViewCustomers, canViewOrders, canViewProducts },
      },
    });
  }),
);

dashboardRouter.get(
  "/report-details",
  asyncHandler(async (request, response) => {
    const { from, to } = rangeSchema.parse(request.query);
    const { kind, after } = z.object({
      kind: z.enum(["orders", "customers"]),
      after: z.uuid().optional(),
    }).parse(request.query);
    const permission = kind === "orders" ? "orders.read" : "customers.read";
    if (!request.auth!.permissions.includes(permission)) {
      throw new HttpError(403, "FORBIDDEN", `The ${permission} permission is required.`);
    }
    const createdAt = {
      gte: new Date(`${from}T00:00:00Z`),
      lt: new Date(Date.parse(`${to}T00:00:00Z`) + dayMs),
    };
    const id = after ? { gt: after } : undefined;
    const rows = kind === "orders"
      ? await prisma.order.findMany({
        where: { createdAt, id },
        orderBy: { id: "asc" },
        take: 101,
        select: {
          id: true, orderNumber: true, createdAt: true, status: true, grandTotal: true, currency: true,
          shippingAddressSnapshot: true,
          user: { select: { firstName: true, lastName: true } },
          items: { orderBy: { id: "asc" }, select: {
            productNameSnapshot: true, variantNameSnapshot: true, skuSnapshot: true,
            quantity: true, unitPrice: true, lineTotal: true, cancelledAt: true,
          } },
        },
      }).then((orders) => orders.map((order) => {
        const snapshot = order.shippingAddressSnapshot;
        const recipient = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
          ? snapshot.recipientName : null;
        return {
          id: order.id, orderNumber: order.orderNumber, createdAt: order.createdAt, status: order.status,
          grandTotal: order.grandTotal, currency: order.currency,
          customerName: typeof recipient === "string" && recipient.trim()
            ? recipient : [order.user?.firstName, order.user?.lastName].filter(Boolean).join(" ") || "Guest customer",
          items: order.items,
        };
      }))
      : await prisma.user.findMany({
        where: { createdAt, id, deletedAt: null, status: "ACTIVE" },
        orderBy: { id: "asc" },
        take: 101,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, createdAt: true },
      });
    const page = rows.slice(0, 100);
    response.set("Cache-Control", "private, no-store");
    response.json({ data: { rows: page, next: rows.length > 100 ? page[page.length - 1].id : null } });
  }),
);

dashboardRouter.get(
  "/overview",
  asyncHandler(async (_request, response) => {
    const [
      revenue,
      orders,
      customers,
      products,
      pendingOrders,
      lowStockProducts,
      recentOrders,
      topProducts,
    ] = await Promise.all([
      prisma.order.aggregate({
        where: { status: { notIn: ["PENDING", "CANCELLED"] } },
        _sum: { grandTotal: true },
      }),
      prisma.order.count(),
      prisma.user.count({ where: { deletedAt: null, status: "ACTIVE" } }),
      prisma.product.count({ where: { deletedAt: null, status: "ACTIVE" } }),
      prisma.order.count({ where: { status: "PENDING" } }),
      countLowStockInventory(),
      prisma.order.findMany({
        take: 10,
        orderBy: { createdAt: "desc" },
        include: { items: true, payments: { orderBy: { createdAt: "desc" }, take: 1 } },
      }),
      prisma.orderItem.groupBy({
        by: ["productId", "productNameSnapshot"],
        where: { cancelledAt: null, order: { status: { notIn: ["PENDING", "CANCELLED"] } } },
        _sum: { quantity: true, lineTotal: true },
        orderBy: { _sum: { quantity: "desc" } },
        take: 10,
      }),
    ]);
    response.json({
      data: {
        totalRevenue: revenue._sum.grandTotal ?? new Prisma.Decimal(0),
        totalOrders: orders,
        totalCustomers: customers,
        totalProducts: products,
        pendingOrders,
        lowStockProducts,
        recentOrders,
        topProducts,
      },
    });
  }),
);

dashboardRouter.get(
  "/sales",
  asyncHandler(async (request, response) => {
    const { days } = z
      .object({ days: z.coerce.number().int().min(1).max(365).default(30) })
      .parse(request.query);
    const data = await prisma.$queryRaw<
      Array<{ day: Date; revenue: Prisma.Decimal; orderCount: bigint }>
    >`
      SELECT date_trunc('day', placed_at) AS day,
             COALESCE(SUM(grand_total), 0)::numeric AS revenue,
             COUNT(*)::bigint AS "orderCount"
      FROM orders
      WHERE placed_at >= NOW() - (${days}::int * INTERVAL '1 day')
        AND status NOT IN ('PENDING', 'CANCELLED')
      GROUP BY date_trunc('day', placed_at)
      ORDER BY day ASC
    `;
    response.json({
      data: data.map((row) => ({
        day: row.day,
        revenue: row.revenue,
        orderCount: Number(row.orderCount),
      })),
    });
  }),
);
