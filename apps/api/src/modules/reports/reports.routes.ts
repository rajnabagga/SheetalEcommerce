import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middleware/auth.js";

export const reportsRouter = Router();
reportsRouter.use(authenticate);

const permissions = {
  orders: "orders.read", products: "catalog.read", inventory: "inventory.read",
  customers: "customers.read", payments: "payments.read", refunds: "orders.read",
  shipments: "orders.read", returns: "orders.read",
} as const;
const kinds = z.enum(["orders", "products", "inventory", "customers", "payments", "refunds", "shipments", "returns"]);
const dayMs = 86_400_000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return value >= "1970-01-01" && value <= "9998-12-31" &&
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Enter a valid UTC date.");
const querySchema = z.object({ kind: kinds, from: date, to: date, after: z.string().uuid().optional() })
  .refine(({ from, to }) => {
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs;
    return days >= 0 && days < 366;
  }, { message: "Choose an inclusive range of up to 366 days.", path: ["to"] });

reportsRouter.get("/capabilities", asyncHandler(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.json({ data: Object.fromEntries(Object.entries(permissions).map(([kind, permission]) =>
    [kind, request.auth!.permissions.includes(permission)])) });
}));

reportsRouter.get("/", asyncHandler(async (request, response) => {
  const { kind, from, to, after } = querySchema.parse(request.query);
  if (!request.auth!.permissions.includes(permissions[kind])) {
    throw new HttpError(403, "FORBIDDEN", `The ${permissions[kind]} permission is required.`);
  }
  const createdAt = { gte: new Date(`${from}T00:00:00Z`), lt: new Date(Date.parse(`${to}T00:00:00Z`) + dayMs) };
  const id = after ? { gt: after } : undefined;
  const page = { take: 101, orderBy: { id: "asc" as const } };
  let columns: string[];
  let records: { id: string; cells: string[] }[];
  switch (kind) {
    case "orders": {
      columns = ["Order", "Created (UTC)", "Status", "Currency", "Grand total", "Customer email"];
      const rows = await prisma.order.findMany({ ...page, where: { id, createdAt }, select: { id: true, orderNumber: true, createdAt: true, status: true, currency: true, grandTotal: true, email: true } });
      records = rows.map((r) => ({ id: r.id, cells: [r.orderNumber, r.createdAt.toISOString(), r.status, r.currency, r.grandTotal.toFixed(2), r.email] }));
      break;
    }
    case "products": {
      columns = ["Product", "Slug", "Status", "Currency", "Base price"];
      const rows = await prisma.product.findMany({ ...page, where: { id, deletedAt: null }, select: { id: true, name: true, slug: true, status: true, currency: true, price: true } });
      records = rows.map((r) => ({ id: r.id, cells: [r.name, r.slug, r.status, r.currency, r.price.toFixed(2)] }));
      break;
    }
    case "inventory": {
      columns = ["Product", "Variant", "SKU", "Location", "Location active", "On hand", "Reserved", "Available"];
      const rows = await prisma.inventory.findMany({ ...page, where: { id }, select: {
        id: true, quantityOnHand: true, quantityReserved: true, location: { select: { name: true, isActive: true } },
        variant: { select: { name: true, sku: true, product: { select: { name: true } } } },
      } });
      records = rows.map((r) => ({ id: r.id, cells: [r.variant.product.name, r.variant.name, r.variant.sku, r.location.name, r.location.isActive ? "Yes" : "No", String(r.quantityOnHand), String(r.quantityReserved), String(r.quantityOnHand - r.quantityReserved)] }));
      break;
    }
    case "customers": {
      columns = ["Created (UTC)", "First name", "Last name", "Email", "Phone", "Status"];
      const rows = await prisma.user.findMany({ ...page, where: { id, createdAt, deletedAt: null, status: { in: ["ACTIVE", "SUSPENDED"] }, roles: { some: { role: { key: "CUSTOMER" } }, every: { role: { key: "CUSTOMER" } } } }, select: { id: true, createdAt: true, firstName: true, lastName: true, email: true, phone: true, status: true } });
      records = rows.map((r) => ({ id: r.id, cells: [r.createdAt.toISOString(), r.firstName ?? "", r.lastName ?? "", r.email ?? "", r.phone ?? "", r.status] }));
      break;
    }
    case "payments": {
      columns = ["Order", "Created (UTC)", "Provider", "Status", "Currency", "Amount", "Provider payment reference"];
      const rows = await prisma.payment.findMany({ ...page, where: { id, createdAt }, select: { id: true, createdAt: true, provider: true, status: true, currency: true, amount: true, providerPaymentId: true, order: { select: { orderNumber: true } } } });
      records = rows.map((r) => ({ id: r.id, cells: [r.order.orderNumber, r.createdAt.toISOString(), r.provider, r.status, r.currency, r.amount.toFixed(2), r.providerPaymentId ?? ""] }));
      break;
    }
    case "refunds": {
      columns = ["Order", "Created (UTC)", "Status", "Currency", "Amount", "Provider refund reference"];
      const rows = await prisma.refund.findMany({ ...page, where: { id, createdAt }, select: { id: true, createdAt: true, status: true, currency: true, amount: true, providerRefundId: true, order: { select: { orderNumber: true } } } });
      records = rows.map((r) => ({ id: r.id, cells: [r.order.orderNumber, r.createdAt.toISOString(), r.status, r.currency, r.amount.toFixed(2), r.providerRefundId ?? ""] }));
      break;
    }
    case "shipments": {
      columns = ["Order", "Created (UTC)", "Provider", "Status", "Courier", "Tracking number", "Shipped (UTC)", "Delivered (UTC)"];
      const rows = await prisma.shipment.findMany({ ...page, where: { id, createdAt }, select: { id: true, createdAt: true, provider: true, status: true, carrier: true, trackingNumber: true, shippedAt: true, deliveredAt: true, order: { select: { orderNumber: true } } } });
      records = rows.map((r) => ({ id: r.id, cells: [r.order.orderNumber, r.createdAt.toISOString(), r.provider, r.status, r.carrier ?? "", r.trackingNumber ?? "", r.shippedAt?.toISOString() ?? "", r.deliveredAt?.toISOString() ?? ""] }));
      break;
    }
    case "returns": {
      columns = ["Order", "Requested (UTC)", "Status", "Provider", "Tracking number", "Reason"];
      const rows = await prisma.returnRequest.findMany({ ...page, where: { id, requestedAt: createdAt }, select: { id: true, requestedAt: true, status: true, provider: true, trackingNumber: true, reason: true, order: { select: { orderNumber: true } } } });
      records = rows.map((r) => ({ id: r.id, cells: [r.order.orderNumber, r.requestedAt.toISOString(), r.status, r.provider ?? "", r.trackingNumber ?? "", r.reason] }));
      break;
    }
  }
  const visible = records.slice(0, 100);
  response.setHeader("Cache-Control", "no-store");
  response.json({ data: { columns, rows: visible.map((r) => r.cells), next: records.length > 100 ? visible[visible.length - 1].id : null } });
}));
