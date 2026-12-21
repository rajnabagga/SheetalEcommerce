ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;

CREATE TABLE "mobile_identities" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "phone" VARCHAR(16) NOT NULL,
  "verified_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mobile_identities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mobile_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "mobile_identities_user_id_key" ON "mobile_identities"("user_id");
CREATE UNIQUE INDEX "mobile_identities_phone_key" ON "mobile_identities"("phone");

CREATE TABLE "mobile_otp_challenges" (
  "phone" VARCHAR(16) NOT NULL,
  "token_hash" VARCHAR(64) NOT NULL,
  "purpose" VARCHAR(8) NOT NULL,
  "user_id" UUID,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "send_count" INTEGER NOT NULL DEFAULT 1,
  "window_started_at" TIMESTAMPTZ(6) NOT NULL,
  "last_sent_at" TIMESTAMPTZ(6) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "consumed_at" TIMESTAMPTZ(6),
  CONSTRAINT "mobile_otp_challenges_pkey" PRIMARY KEY ("phone"),
  CONSTRAINT "mobile_otp_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "mobile_otp_challenges_token_hash_key" ON "mobile_otp_challenges"("token_hash");
CREATE INDEX "mobile_otp_challenges_expires_at_idx" ON "mobile_otp_challenges"("expires_at");
