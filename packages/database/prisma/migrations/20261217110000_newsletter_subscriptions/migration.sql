CREATE TYPE "newsletter_subscription_status" AS ENUM ('PENDING', 'SUBSCRIBED', 'UNSUBSCRIBED');

CREATE TABLE "newsletter_subscriptions" (
  "id" UUID NOT NULL,
  "email" VARCHAR(320) NOT NULL,
  "status" "newsletter_subscription_status" NOT NULL DEFAULT 'PENDING',
  "confirmation_token_hash" CHAR(64),
  "confirmation_expires_at" TIMESTAMPTZ(6),
  "unsubscribe_token_hash" CHAR(64) NOT NULL,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "subscribed_at" TIMESTAMPTZ(6),
  "unsubscribed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "newsletter_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "newsletter_subscriptions_email_key" ON "newsletter_subscriptions"("email");
CREATE UNIQUE INDEX "newsletter_subscriptions_confirmation_token_hash_key" ON "newsletter_subscriptions"("confirmation_token_hash");
CREATE UNIQUE INDEX "newsletter_subscriptions_unsubscribe_token_hash_key" ON "newsletter_subscriptions"("unsubscribe_token_hash");
CREATE INDEX "newsletter_subscriptions_status_requested_at_idx" ON "newsletter_subscriptions"("status", "requested_at");

INSERT INTO "permissions" ("id", "key", "description", "updated_at")
VALUES (gen_random_uuid(), 'newsletter.read', 'View newsletter subscribers and their consent status.', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "updated_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" = 'ADMIN' AND p."key" = 'newsletter.read'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
