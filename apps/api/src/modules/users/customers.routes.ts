import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const customersRouter = Router();

const customerWhere: Prisma.UserWhereInput = {
  deletedAt: null,
  status: { in: ["ACTIVE", "SUSPENDED"] },
  roles: {
    some: { role: { key: "CUSTOMER" } },
    every: { role: { key: "CUSTOMER" } },
  },
};

const profileSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  status: true,
  emailVerifiedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

async function requireCustomer(id: string) {
  const customer = await prisma.user.findFirst({
    where: { ...customerWhere, id },
    select: { id: true },
  });
  if (!customer) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found.");
}

customersRouter.use(authenticate, requirePermission("customers.read"));

customersRouter.get("/", asyncHandler(async (request, response) => {
  const pagination = parsePagination(request.query);
  const input = z.object({
    q: z.string().trim().max(120).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  }).parse(request.query);
  const where: Prisma.UserWhereInput = {
    ...customerWhere,
    ...(input.status ? { status: input.status } : {}),
    ...(input.q ? {
      OR: [
        { firstName: { contains: input.q, mode: "insensitive" } },
        { lastName: { contains: input.q, mode: "insensitive" } },
        { email: { contains: input.q, mode: "insensitive" } },
        { phone: { contains: input.q, mode: "insensitive" } },
      ],
    } : {}),
  };
  const [customers, total] = await prisma.$transaction([
    prisma.user.findMany({ where, select: profileSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: pagination.skip, take: pagination.limit }),
    prisma.user.count({ where }),
  ]);
  response.setHeader("Cache-Control", "no-store");
  sendPage(response, customers, total, pagination);
}));

customersRouter.get("/:id", asyncHandler(async (request, response) => {
  const id = routeId(request);
  const customer = await prisma.user.findFirst({
    where: { ...customerWhere, id },
    select: {
      ...profileSelect,
      addresses: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, label: true, recipientName: true, phone: true, addressLine1: true,
          addressLine2: true, locality: true, city: true, region: true, postalCode: true,
          countryCode: true, isDefaultShipping: true, isDefaultBilling: true,
        },
      },
    },
  });
  if (!customer) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found.");
  response.setHeader("Cache-Control", "no-store");
  response.json({ data: {
    ...customer,
    permissions: {
      canEdit: request.auth!.permissions.includes("customers.write"),
      canViewOrders: request.auth!.permissions.includes("orders.read"),
      canViewReviews: request.auth!.permissions.includes("reviews.read"),
    },
  } });
}));

customersRouter.patch("/:id", requirePermission("customers.write"), asyncHandler(async (request, response) => {
  const id = routeId(request);
  const input = z.object({
    firstName: z.string().trim().min(1).max(100).nullable().optional(),
    lastName: z.string().trim().min(1).max(100).nullable().optional(),
    phone: z.string().trim().min(6).max(32).nullable().optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).parse(request.body);
  const customer = await prisma.$transaction(async (transaction) => {
    const updated = await transaction.user.updateMany({
      where: { ...customerWhere, id },
      data: input,
    });
    if (updated.count !== 1) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Customer was not found.");
    return transaction.user.findFirstOrThrow({ where: { ...customerWhere, id }, select: profileSelect });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  response.setHeader("Cache-Control", "no-store");
  response.json({ data: customer });
}));

customersRouter.get("/:id/orders", requirePermission("orders.read"), asyncHandler(async (request, response) => {
  const id = routeId(request);
  const pagination = parsePagination(request.query);
  await requireCustomer(id);
  const where = { userId: id };
  const [orders, total] = await prisma.$transaction([
    prisma.order.findMany({
      where, skip: pagination.skip, take: pagination.limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true, orderNumber: true, status: true, grandTotal: true, currency: true,
        checkoutProvider: true, createdAt: true,
        items: { select: { id: true, productNameSnapshot: true, variantNameSnapshot: true, quantity: true, cancelledAt: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);
  response.setHeader("Cache-Control", "no-store");
  sendPage(response, orders, total, pagination);
}));

customersRouter.get("/:id/reviews", requirePermission("reviews.read"), asyncHandler(async (request, response) => {
  const id = routeId(request);
  const pagination = parsePagination(request.query);
  await requireCustomer(id);
  const where = { userId: id, deletedAt: null };
  const [reviews, total] = await prisma.$transaction([
    prisma.review.findMany({
      where, skip: pagination.skip, take: pagination.limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, rating: true, title: true, body: true, status: true, createdAt: true, product: { select: { name: true } } },
    }),
    prisma.review.count({ where }),
  ]);
  response.setHeader("Cache-Control", "no-store");
  sendPage(response, reviews, total, pagination);
}));

customersRouter.get("/:id/returns", requirePermission("orders.read"), asyncHandler(async (request, response) => {
  const id = routeId(request);
  const pagination = parsePagination(request.query);
  await requireCustomer(id);
  const where = { userId: id };
  const [returns, total] = await prisma.$transaction([
    prisma.returnRequest.findMany({
      where, skip: pagination.skip, take: pagination.limit,
      orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
      select: {
        id: true, status: true, reason: true, decisionNote: true, requestedAt: true,
        order: { select: { orderNumber: true } },
        items: { select: { quantity: true, reason: true, orderItem: { select: { productNameSnapshot: true, variantNameSnapshot: true } } } },
      },
    }),
    prisma.returnRequest.count({ where }),
  ]);
  response.setHeader("Cache-Control", "no-store");
  sendPage(response, returns, total, pagination);
}));
