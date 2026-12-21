import { Router } from "express";
import { AppointmentStatus, type Prisma } from "@prisma/client";
import { appointmentRequestSchema } from "@sheetal/validation";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { appointmentRateLimit } from "../../middleware/rate-limit.js";
import { deliverAppointmentEmail } from "./appointment-email.js";

export const appointmentsRouter = Router();

appointmentsRouter.post(
  "/",
  appointmentRateLimit,
  asyncHandler(async (request, response) => {
    const input = appointmentRequestSchema.parse(request.body);
    const appointment = await prisma.appointment.upsert({
      where: { submissionKey: input.submissionKey },
      create: input,
      update: {},
    });
    if (
      Object.entries(input).some(
        ([key, value]) => appointment[key as keyof typeof input] !== value,
      )
    ) {
      throw new HttpError(
        409,
        "APPOINTMENT_KEY_REUSED",
        "This submission was already used. Reopen the form to make a new request.",
      );
    }
    const saved = await deliverAppointmentEmail(appointment.id, "admin");
    response.status(201).json({
      data: {
        id: saved.id,
        status: saved.status,
        adminEmailStatus: saved.adminEmailStatus,
      },
    });
  }),
);

appointmentsRouter.use(authenticate);
appointmentsRouter.get(
  "/",
  requirePermission("appointments.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        status: z.nativeEnum(AppointmentStatus).optional(),
        search: z.string().trim().max(200).default(""),
      })
      .parse(request.query);
    const where: Prisma.AppointmentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: ["name", "email", "contact", "city"].map((field) => ({
              [field]: { contains: query.search, mode: "insensitive" },
            })),
          }
        : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.appointment.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.appointment.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

appointmentsRouter.patch(
  "/:id",
  requirePermission("appointments.read", "appointments.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const { status } = z
      .object({ status: z.enum(["ACCEPTED", "REJECTED"]) })
      .parse(request.body);
    const changed = await prisma.appointment.updateMany({
      where: { id, status: "PENDING" },
      data: { status, decidedAt: new Date(), customerEmailStatus: "QUEUED" },
    });
    if (!changed.count) {
      const existing = await prisma.appointment.findUniqueOrThrow({ where: { id } });
      if (existing.status !== status) {
        throw new HttpError(
          409,
          "APPOINTMENT_ALREADY_DECIDED",
          "This appointment has already been reviewed. Refresh to see its current status.",
        );
      }
    }
    const saved = await deliverAppointmentEmail(id, "customer");
    response.json({ data: saved });
  }),
);

appointmentsRouter.post(
  "/:id/retry-email",
  requirePermission("appointments.read", "appointments.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const { kind } = z
      .object({ kind: z.enum(["admin", "customer"]) })
      .parse(request.body);
    const saved = await deliverAppointmentEmail(id, kind, true);
    response.json({ data: saved });
  }),
);
