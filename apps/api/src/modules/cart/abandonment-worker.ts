import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { storefrontProductPath } from "@sheetal/shared";
import { z } from "zod";
import { createOpaqueToken, hashOpaqueToken } from "../../lib/auth-tokens.js";
import { sendTransactionalEmail } from "../../lib/email.js";
import { brandedEmail, emailActionHtml, escapeEmailHtml } from "../../lib/email-template.js";
import { HttpError } from "../../lib/http-error.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { abandonmentSettingKey, abandonmentSettings } from "./abandonment-settings.js";

const itemsSchema = z.array(z.object({
  variantId: z.string().uuid(),
  quantity: z.number().int().min(1).max(100),
})).max(100);

type Candidate = {
  userId: string;
  revision: number;
  subscriptionId: string;
  subscriptionRequestedAt: Date;
  delayHours: number;
};

export async function runAbandonmentSweep() {
  const setting = await prisma.storeSetting.findUnique({ where: { key: abandonmentSettingKey } });
  const config = abandonmentSettings(setting?.value);
  if (!config.enabled) return;
  const candidates = await prisma.$queryRaw<Candidate[]>`
    SELECT s."user_id" AS "userId", s."revision", n."id" AS "subscriptionId",
           n."requested_at" AS "subscriptionRequestedAt", due."delayHours"
    FROM "abandoned_cart_snapshots" s
    JOIN "users" u ON u."id" = s."user_id"
    JOIN "newsletter_subscriptions" n ON n."email" = lower(u."email")
    CROSS JOIN LATERAL (
      SELECT max(h) AS "delayHours"
      FROM unnest(ARRAY[${Prisma.join(config.delayHours)}]::integer[]) h
      WHERE s."changed_at" + h * INTERVAL '1 hour' <= CURRENT_TIMESTAMP
    ) due
    WHERE due."delayHours" IS NOT NULL
      AND s."items" <> '[]'::jsonb
      AND u."status" = 'ACTIVE' AND u."deleted_at" IS NULL AND u."email_verified_at" IS NOT NULL
      AND n."status" = 'SUBSCRIBED'
      AND s."subscription_requested_at" = n."requested_at"
      AND EXISTS (
        SELECT 1 FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."role_id"
        WHERE ur."user_id" = u."id" AND r."key" = 'CUSTOMER'
      )
      AND NOT EXISTS (
        SELECT 1 FROM "abandoned_cart_deliveries" d
        WHERE d."user_id" = s."user_id" AND d."revision" = s."revision"
          AND (d."delay_hours" >= due."delayHours" OR (
            d."delay_hours" IS NULL AND d."created_at" >= s."changed_at" + due."delayHours" * INTERVAL '1 hour'
          ))
      )
    ORDER BY s."changed_at", s."user_id"
    LIMIT 50
  `;
  for (const candidate of candidates) {
    const cutoff = new Date(Date.now() - candidate.delayHours * 60 * 60 * 1000);
    const token = createOpaqueToken();
    const deliveryId = randomUUID();
    const claimed = await prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO "abandoned_cart_deliveries"
        ("id", "user_id", "revision", "delay_hours", "subscription_id", "subscription_requested_at", "unsubscribe_token_hash", "status")
      SELECT ${deliveryId}::uuid, s."user_id", s."revision", ${candidate.delayHours}, n."id", n."requested_at",
             ${hashOpaqueToken(token)}, 'SENDING'
      FROM "abandoned_cart_snapshots" s
      JOIN "users" u ON u."id" = s."user_id"
      JOIN "newsletter_subscriptions" n ON n."id" = ${candidate.subscriptionId}::uuid
      WHERE s."user_id" = ${candidate.userId}::uuid AND s."revision" = ${candidate.revision}
        AND s."changed_at" <= ${cutoff} AND s."items" <> '[]'::jsonb
        AND u."status" = 'ACTIVE' AND u."deleted_at" IS NULL AND u."email_verified_at" IS NOT NULL
        AND n."email" = lower(u."email") AND n."status" = 'SUBSCRIBED'
        AND s."subscription_requested_at" = n."requested_at"
        AND n."requested_at" = ${candidate.subscriptionRequestedAt}
        AND NOT EXISTS (
          SELECT 1 FROM "abandoned_cart_deliveries" d
          WHERE d."user_id" = s."user_id" AND d."revision" = s."revision"
            AND (d."delay_hours" >= ${candidate.delayHours} OR (
              d."delay_hours" IS NULL AND d."created_at" >= s."changed_at" + ${candidate.delayHours} * INTERVAL '1 hour'
            ))
        )
      ON CONFLICT ("user_id", "revision", "delay_hours") DO NOTHING
      RETURNING "id"
    `;
    if (!claimed.length) continue;

    try {
      const [snapshot, subscription, currentSetting] = await Promise.all([
        prisma.abandonedCartSnapshot.findUnique({
          where: { userId: candidate.userId },
          include: { user: { select: {
            email: true, emailVerifiedAt: true, status: true, deletedAt: true,
            roles: { select: { role: { select: { key: true } } } },
          } } },
        }),
        prisma.newsletterSubscription.findUnique({ where: { id: candidate.subscriptionId } }),
        prisma.storeSetting.findUnique({ where: { key: abandonmentSettingKey } }),
      ]);
      const currentConfig = abandonmentSettings(currentSetting?.value);
      if (!currentConfig.enabled) {
        await prisma.abandonedCartDelivery.delete({ where: { id: deliveryId } });
        continue;
      }
      const latestDue = snapshot
        ? currentConfig.delayHours.filter((hours) => snapshot.changedAt.getTime() <= Date.now() - hours * 60 * 60 * 1000).at(-1)
        : undefined;
      if (snapshot && latestDue !== candidate.delayHours) {
        await prisma.abandonedCartDelivery.delete({ where: { id: deliveryId } });
        continue;
      }
      if (
        !snapshot || snapshot.revision !== candidate.revision ||
        snapshot.user.status !== "ACTIVE" || snapshot.user.deletedAt ||
        !snapshot.user.roles.some(({ role }) => role.key === "CUSTOMER") ||
        !snapshot.user.emailVerifiedAt || !snapshot.user.email ||
        subscription?.status !== "SUBSCRIBED" ||
        subscription.email !== snapshot.user.email.toLowerCase() ||
        subscription.requestedAt.getTime() !== candidate.subscriptionRequestedAt.getTime()
      ) {
        await prisma.abandonedCartDelivery.update({
          where: { id: deliveryId }, data: { status: "SKIPPED", errorCode: "CART_OR_SUBSCRIPTION_CHANGED" },
        });
        continue;
      }
      const items = itemsSchema.parse(snapshot.items);
      const variants = await prisma.productVariant.findMany({
        where: {
          id: { in: items.map((item) => item.variantId) },
          isActive: true, deletedAt: null,
          product: { status: "ACTIVE", deletedAt: null },
        },
        include: { product: { include: { categories: { include: { category: true } } } } },
      });
      if (!variants.length) {
        await prisma.abandonedCartDelivery.update({
          where: { id: deliveryId }, data: { status: "SKIPPED", errorCode: "NO_AVAILABLE_PRODUCTS" },
        });
        continue;
      }
      const base = process.env.STOREFRONT_URL ?? "http://localhost:3000";
      const unsubscribe = new URL(`/newsletter/unsubscribe#${token}`, base).toString();
      const products = variants.map(({ product }) => ({
        name: product.name,
        url: new URL(storefrontProductPath(product), base).toString(),
      }));
      const list = products.map(({ name, url }) =>
        `<li style="margin:8px 0"><a href="${escapeEmailHtml(url)}" style="color:#17352a">${escapeEmailHtml(name)}</a></li>`,
      ).join("");
      const template = await brandedEmail({
        title: "Still thinking it over?",
        eyebrow: "Your shopping bag",
        bodyHtml: `<p style="color:#46544c;line-height:1.7">You left these pieces in your bag:</p><ul style="text-align:left;color:#46544c">${list}</ul>${emailActionHtml("Continue shopping", products[0].url)}<p style="margin-top:24px;font-size:12px"><a href="${escapeEmailHtml(unsubscribe)}">Unsubscribe from marketing emails</a></p>`,
        signature: true,
      });
      await sendTransactionalEmail({
        to: snapshot.user.email,
        subject: "Your Studio By Sheetal bag",
        text: `You left these pieces in your bag:\n${products.map(({ name, url }) => `${name}: ${url}`).join("\n")}\n\nUnsubscribe: ${unsubscribe}`,
        ...template,
        idempotencyKey: `abandoned-cart/${deliveryId}`,
      });
      await prisma.abandonedCartDelivery.update({
        where: { id: deliveryId }, data: { status: "SENT", sentAt: new Date() },
      });
    } catch (error) {
      const code = error instanceof HttpError ? error.code : "REMINDER_DELIVERY_FAILED";
      await prisma.abandonedCartDelivery.update({
        where: { id: deliveryId }, data: { status: "FAILED", errorCode: code },
      });
      logger.error({ err: error, deliveryId }, "Abandoned cart reminder failed.");
    }
  }
}

export function startAbandonmentWorker() {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      await runAbandonmentSweep();
    } catch (error) {
      logger.error({ err: error }, "Abandoned cart reminder sweep failed.");
    } finally {
      running = false;
    }
  }
  void run();
  const timer = setInterval(() => void run(), 60_000);
  return () => clearInterval(timer);
}
