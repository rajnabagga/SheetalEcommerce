import { Router } from "express";
import {
  NotificationChannel,
  NotificationStatus,
  type Notification,
  Prisma,
} from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { brandedEmail, emailTextHtml } from "../../lib/email-template.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

const emailApiKey = () => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    throw new HttpError(
      503,
      "EMAIL_PROVIDER_NOT_CONFIGURED",
      "Email delivery requires RESEND_API_KEY and EMAIL_FROM.",
    );
  }
  return { apiKey, from };
};

async function deliverEmail(notification: Notification) {
  const { apiKey, from } = emailApiKey();
  const payload = z
    .object({
      subject: z.string().trim().min(1).max(200),
      text: z.string().max(20_000).optional(),
      html: z.string().max(50_000).optional(),
    })
    .refine((value) => value.text || value.html, {
      message: "Email requires text or HTML content.",
    })
    .parse(notification.payload);

  const bodyHtml = payload.html || (payload.text ? emailTextHtml(payload.text) : null);
  if (!bodyHtml) throw new HttpError(400, "INVALID_EMAIL_CONTENT", "Email requires text or HTML content.");
  const template = await brandedEmail({ title: payload.subject, bodyHtml });
  let providerResponse: Response;
  try {
    providerResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "Idempotency-Key": notification.idempotencyKey ?? notification.id,
      },
      body: JSON.stringify({
        from,
        to: [notification.recipient],
        subject: payload.subject,
        text: payload.text,
        html: template.html,
        attachments: template.inlineImages.map(({ filename, content, contentId }) => ({
          filename,
          content: content.toString("base64"),
          content_id: contentId,
        })),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new HttpError(
      502,
      "EMAIL_PROVIDER_UNAVAILABLE",
      "Resend could not be reached.",
    );
  }
  const body: unknown = await providerResponse.json().catch(() => null);
  const parsed = z.object({ id: z.string() }).safeParse(body);
  if (!providerResponse.ok || !parsed.success) {
    throw new HttpError(502, "EMAIL_PROVIDER_ERROR", "Resend rejected the email.");
  }
  return parsed.data.id;
}

notificationsRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const isAdmin = request.auth!.permissions.includes("notifications.read");
    const where = isAdmin ? {} : { userId: request.auth!.userId };
    const [data, total] = await prisma.$transaction([
      prisma.notification.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
      }),
      prisma.notification.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

notificationsRouter.post(
  "/",
  requirePermission("notifications.write"),
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        userId: z.string().uuid().optional(),
        channel: z.nativeEnum(NotificationChannel),
        recipient: z.string().trim().min(1).max(320),
        templateKey: z.string().trim().min(1).max(120),
        idempotencyKey: z.string().trim().min(16).max(128),
        payload: z
          .object({
            subject: z.string().trim().max(200).optional(),
            text: z.string().max(20_000).optional(),
            html: z.string().max(50_000).optional(),
          })
          .default({}),
      })
      .superRefine((value, context) => {
        if (value.channel === NotificationChannel.EMAIL) {
          if (!z.string().email().safeParse(value.recipient).success) {
            context.addIssue({
              code: "custom",
              path: ["recipient"],
              message: "Email notifications require a valid email address.",
            });
          }
          if (!value.payload.subject || (!value.payload.text && !value.payload.html)) {
            context.addIssue({
              code: "custom",
              path: ["payload"],
              message:
                "Email notifications require a subject and text or HTML content.",
            });
          }
        }
        if (value.channel === NotificationChannel.IN_APP && !value.userId) {
          context.addIssue({
            code: "custom",
            path: ["userId"],
            message: "In-app notifications must be assigned to a user.",
          });
        }
      })
      .parse(request.body);

    if (input.channel === NotificationChannel.SMS) {
      throw new HttpError(
        503,
        "SMS_PROVIDER_NOT_CONFIGURED",
        "SMS delivery is unavailable because no SMS provider is configured.",
      );
    }
    if (input.channel === NotificationChannel.EMAIL) emailApiKey();
    if (input.userId) {
      await prisma.user.findFirstOrThrow({
        where: { id: input.userId, status: "ACTIVE", deletedAt: null },
        select: { id: true },
      });
    }

    const notification = await prisma.notification.create({
      data: {
        userId: input.userId,
        channel: input.channel,
        status:
          input.channel === NotificationChannel.IN_APP
            ? NotificationStatus.DELIVERED
            : NotificationStatus.QUEUED,
        recipient: input.recipient,
        templateKey: input.templateKey,
        payload: input.payload as Prisma.InputJsonValue,
        idempotencyKey: input.idempotencyKey,
        sentAt: input.channel === NotificationChannel.IN_APP ? new Date() : null,
      },
    });

    if (input.channel === NotificationChannel.EMAIL) {
      let providerId: string;
      try {
        providerId = await deliverEmail(notification);
      } catch (error) {
        await prisma.notification.update({
          where: { id: notification.id },
          data: {
            status: NotificationStatus.FAILED,
            failureCode: error instanceof HttpError ? error.code : "DELIVERY_FAILED",
          },
        });
        throw error;
      }
      const sent = await prisma.notification.update({
        where: { id: notification.id },
        data: { status: NotificationStatus.SENT, providerId, sentAt: new Date() },
      });
      response.status(201).json({ data: sent });
      return;
    }
    response.status(201).json({ data: notification });
  }),
);

notificationsRouter.post(
  "/:id/retry",
  requirePermission("notifications.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const notification = await prisma.notification.findUniqueOrThrow({ where: { id } });
    if (
      notification.channel !== NotificationChannel.EMAIL ||
      notification.status !== NotificationStatus.FAILED
    ) {
      throw new HttpError(
        409,
        "NOTIFICATION_NOT_RETRYABLE",
        "Only failed email notifications can be retried.",
      );
    }
    let providerId: string;
    try {
      providerId = await deliverEmail(notification);
    } catch (error) {
      await prisma.notification.update({
        where: { id },
        data: {
          status: NotificationStatus.FAILED,
          failureCode: error instanceof HttpError ? error.code : "DELIVERY_FAILED",
        },
      });
      throw error;
    }
    const sent = await prisma.notification.update({
      where: { id },
      data: {
        status: NotificationStatus.SENT,
        providerId,
        sentAt: new Date(),
        failureCode: null,
      },
    });
    response.json({ data: sent });
  }),
);

notificationsRouter.patch(
  "/:id/cancel",
  requirePermission("notifications.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const notification = await prisma.notification.findUniqueOrThrow({ where: { id } });
    if (notification.status !== NotificationStatus.QUEUED) {
      throw new HttpError(
        409,
        "NOTIFICATION_NOT_QUEUED",
        "Only queued notifications can be cancelled.",
      );
    }
    const updated = await prisma.notification.update({
      where: { id },
      data: { status: NotificationStatus.CANCELLED },
    });
    response.json({ data: updated });
  }),
);
