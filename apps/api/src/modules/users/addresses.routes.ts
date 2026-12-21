import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middleware/auth.js";

export const addressesRouter = Router();
addressesRouter.use(authenticate);

const addressSchema = z.object({
  label: z.string().trim().max(80).nullable().optional(),
  recipientName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(6).max(32),
  addressLine1: z.string().trim().min(1).max(255),
  addressLine2: z.string().trim().max(255).nullable().optional(),
  locality: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(120),
  region: z.string().trim().min(1).max(120),
  postalCode: z.string().trim().min(1).max(24),
  countryCode: z.string().trim().length(2).default("IN"),
  isDefaultShipping: z.boolean().default(false),
  isDefaultBilling: z.boolean().default(false),
});

addressesRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const addresses = await prisma.address.findMany({
      where: { userId: request.auth!.userId, deletedAt: null },
      orderBy: [{ isDefaultShipping: "desc" }, { createdAt: "desc" }],
    });
    response.json({ data: addresses });
  }),
);

addressesRouter.post(
  "/",
  asyncHandler(async (request, response) => {
    const input = addressSchema.parse(request.body);
    const address = await prisma.$transaction(async (transaction) => {
      if (input.isDefaultShipping) {
        await transaction.address.updateMany({
          where: { userId: request.auth!.userId, deletedAt: null },
          data: { isDefaultShipping: false },
        });
      }
      if (input.isDefaultBilling) {
        await transaction.address.updateMany({
          where: { userId: request.auth!.userId, deletedAt: null },
          data: { isDefaultBilling: false },
        });
      }
      return transaction.address.create({
        data: {
          ...input,
          userId: request.auth!.userId,
          countryCode: input.countryCode.toUpperCase(),
        },
      });
    });
    response.status(201).json({ data: address });
  }),
);

addressesRouter.patch(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = addressSchema.partial().parse(request.body);
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one address field to update.",
      );
    }
    const address = await prisma.$transaction(async (transaction) => {
      const current = await transaction.address.findFirst({
        where: { id, userId: request.auth!.userId, deletedAt: null },
      });
      if (!current)
        throw new HttpError(404, "ADDRESS_NOT_FOUND", "Address was not found.");
      if (input.isDefaultShipping) {
        await transaction.address.updateMany({
          where: { userId: request.auth!.userId, deletedAt: null, id: { not: id } },
          data: { isDefaultShipping: false },
        });
      }
      if (input.isDefaultBilling) {
        await transaction.address.updateMany({
          where: { userId: request.auth!.userId, deletedAt: null, id: { not: id } },
          data: { isDefaultBilling: false },
        });
      }
      return transaction.address.update({
        where: { id },
        data: {
          ...input,
          ...(input.countryCode
            ? { countryCode: input.countryCode.toUpperCase() }
            : {}),
        },
      });
    });
    response.json({ data: address });
  }),
);

addressesRouter.delete(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const deleted = await prisma.address.updateMany({
      where: { id, userId: request.auth!.userId, deletedAt: null },
      data: {
        deletedAt: new Date(),
        isDefaultShipping: false,
        isDefaultBilling: false,
      },
    });
    if (deleted.count === 0) {
      throw new HttpError(404, "ADDRESS_NOT_FOUND", "Address was not found.");
    }
    response.status(204).end();
  }),
);
