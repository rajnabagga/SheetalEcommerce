import { randomUUID } from "node:crypto";
import { Router } from "express";
import { NewsletterSubscriptionStatus, type Prisma } from "@prisma/client";
import { z } from "zod";
import { createOpaqueToken, hashOpaqueToken } from "../../lib/auth-tokens.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { sendTransactionalEmail } from "../../lib/email.js";
import { brandedEmail } from "../../lib/email-template.js";
import { HttpError } from "../../lib/http-error.js";
import { logger } from "../../lib/logger.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { newsletterRateLimit } from "../../middleware/rate-limit.js";

export const newsletterRouter = Router();

const emailSchema = z.object({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()),
});
const tokenSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

newsletterRouter.post(
  "/subscribe",
  newsletterRateLimit,
  asyncHandler(async (request, response) => {
    const { email } = emailSchema.parse(request.body);
    const unsubscribeToken = createOpaqueToken();
    const unsubscribeHash = hashOpaqueToken(unsubscribeToken);
    const now = new Date();
    const id = randomUUID();
    const changed = await prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO "newsletter_subscriptions"
        ("id", "email", "status", "unsubscribe_token_hash", "requested_at",
         "subscribed_at", "created_at", "updated_at")
      VALUES
        (${id}::uuid, ${email}, 'SUBSCRIBED', ${unsubscribeHash}, ${now},
         ${now}, ${now}, ${now})
      ON CONFLICT ("email") DO UPDATE SET
        "status" = 'SUBSCRIBED', "confirmation_expires_at" = NULL,
        "unsubscribe_token_hash" = EXCLUDED."unsubscribe_token_hash",
        "requested_at" = EXCLUDED."requested_at",
        "subscribed_at" = EXCLUDED."subscribed_at", "unsubscribed_at" = NULL,
        "updated_at" = EXCLUDED."updated_at"
      WHERE "newsletter_subscriptions"."status" <> 'SUBSCRIBED'
      RETURNING "id"
    `;
    response.json({
      data: { message: "You have been subscribed to our newsletter successfully." },
    });
    if (changed.length) {
      void (async () => {
        const template = await brandedEmail({
          title: "Thank you for subscribing",
          eyebrow: "Welcome to our community",
          bodyHtml: `<p style="margin:0;color:#46544c;font-size:16px;line-height:1.7;">We're delighted to have you with us. Look out for our latest collections, updates and inspiration, delivered to your inbox.</p>`,
          signature: true,
        });
        await sendTransactionalEmail({
          to: email,
          subject: "Welcome to the Studio By Sheetal newsletter",
          text: "Welcome to Studio By Sheetal!\n\nThank you for subscribing to our newsletter. We look forward to sharing our latest collections, updates and inspiration with you.\n\nWith love,\nStudio By Sheetal",
          ...template,
          idempotencyKey: `newsletter/${changed[0].id}/${unsubscribeHash}`,
        });
      })().catch((error: unknown) => {
        logger.error(
          { err: error, subscriptionId: changed[0].id },
          "Newsletter welcome email could not be sent.",
        );
      });
    }
  }),
);

newsletterRouter.post(
  "/confirm",
  asyncHandler(async (request, response) => {
    const { token } = tokenSchema.parse(request.body);
    const now = new Date();
    const result = await prisma.newsletterSubscription.updateMany({
      where: {
        confirmationTokenHash: hashOpaqueToken(token),
        status: "PENDING",
        confirmationExpiresAt: { gt: now },
      },
      data: {
        status: "SUBSCRIBED",
        subscribedAt: now,
        unsubscribedAt: null,
        confirmationExpiresAt: null,
      },
    });
    if (!result.count) {
      const existing = await prisma.newsletterSubscription.findUnique({
        where: { confirmationTokenHash: hashOpaqueToken(token) },
        select: { status: true },
      });
      if (existing?.status !== "SUBSCRIBED") {
        throw new HttpError(
          400,
          "NEWSLETTER_LINK_INVALID",
          "This confirmation link is invalid or expired. Please subscribe again.",
        );
      }
    }
    response.json({ data: { message: "Your newsletter subscription is confirmed." } });
  }),
);

newsletterRouter.post(
  "/unsubscribe",
  asyncHandler(async (request, response) => {
    const { token } = tokenSchema.parse(request.body);
    const tokenHash = hashOpaqueToken(token);
    const result = await prisma.newsletterSubscription.updateMany({
      where: {
        unsubscribeTokenHash: tokenHash,
        status: { in: ["PENDING", "SUBSCRIBED"] },
      },
      data: {
        status: "UNSUBSCRIBED",
        unsubscribedAt: new Date(),
        confirmationTokenHash: null,
        confirmationExpiresAt: null,
      },
    });
    if (!result.count) {
      const original = await prisma.newsletterSubscription.findUnique({
        where: { unsubscribeTokenHash: tokenHash },
        select: { status: true },
      });
      if (original?.status === "UNSUBSCRIBED") {
        response.json({ data: { message: "You have been unsubscribed from the newsletter." } });
        return;
      }
      const delivery = await prisma.abandonedCartDelivery.findUnique({
        where: { unsubscribeTokenHash: tokenHash },
        select: { subscriptionId: true, subscriptionRequestedAt: true },
      });
      if (delivery) {
        await prisma.newsletterSubscription.updateMany({
          where: {
            id: delivery.subscriptionId,
            requestedAt: delivery.subscriptionRequestedAt,
            status: { in: ["PENDING", "SUBSCRIBED"] },
          },
          data: {
            status: "UNSUBSCRIBED",
            unsubscribedAt: new Date(),
            confirmationTokenHash: null,
            confirmationExpiresAt: null,
          },
        });
      }
      const existing = delivery ? await prisma.newsletterSubscription.findFirst({
        where: { id: delivery.subscriptionId, requestedAt: delivery.subscriptionRequestedAt },
        select: { status: true },
      }) : null;
      if (existing?.status !== "UNSUBSCRIBED") {
        throw new HttpError(
          400,
          "NEWSLETTER_LINK_INVALID",
          "This unsubscribe link is invalid or no longer active.",
        );
      }
    }
    response.json({
      data: { message: "You have been unsubscribed from the newsletter." },
    });
  }),
);

newsletterRouter.get(
  "/subscribers",
  authenticate,
  requirePermission("newsletter.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        status: z.nativeEnum(NewsletterSubscriptionStatus).optional(),
        search: z.string().trim().max(320).default(""),
      })
      .parse(request.query);
    const where: Prisma.NewsletterSubscriptionWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? { email: { contains: query.search, mode: "insensitive" } }
        : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.newsletterSubscription.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          email: true,
          status: true,
          requestedAt: true,
          subscribedAt: true,
          unsubscribedAt: true,
        },
      }),
      prisma.newsletterSubscription.count({ where }),
    ]);
    response.setHeader("Cache-Control", "no-store");
    sendPage(response, data, total, pagination);
  }),
);
