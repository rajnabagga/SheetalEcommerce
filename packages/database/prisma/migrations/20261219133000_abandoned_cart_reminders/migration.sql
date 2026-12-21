BEGIN;

CREATE TABLE "abandoned_cart_snapshots" (
  "user_id" UUID PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "items" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "client_revision" UUID NOT NULL,
  "consumed_revision" UUID,
  "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "abandoned_cart_snapshots_changed_at_idx" ON "abandoned_cart_snapshots"("changed_at");

CREATE TABLE "abandoned_cart_consumed_sessions" (
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "session_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("user_id", "session_id")
);

CREATE TABLE "abandoned_cart_deliveries" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "abandoned_cart_snapshots"("user_id") ON DELETE CASCADE,
  "revision" INTEGER NOT NULL,
  "subscription_id" UUID NOT NULL REFERENCES "newsletter_subscriptions"("id") ON DELETE CASCADE,
  "subscription_requested_at" TIMESTAMPTZ(6) NOT NULL,
  "unsubscribe_token_hash" CHAR(64) NOT NULL UNIQUE,
  "status" VARCHAR(20) NOT NULL,
  "error_code" VARCHAR(100),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sent_at" TIMESTAMPTZ(6),
  UNIQUE ("user_id", "revision")
);
CREATE INDEX "abandoned_cart_deliveries_status_created_at_idx" ON "abandoned_cart_deliveries"("status", "created_at");

COMMIT;
