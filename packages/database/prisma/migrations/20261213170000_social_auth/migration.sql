CREATE TABLE "social_identities" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "provider" VARCHAR(16) NOT NULL,
  "provider_user_id" VARCHAR(255) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "social_identities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "social_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "social_identities_provider_provider_user_id_key" ON "social_identities"("provider", "provider_user_id");
CREATE UNIQUE INDEX "social_identities_user_id_provider_key" ON "social_identities"("user_id", "provider");

CREATE TABLE "social_auth_attempts" (
  "state_hash" VARCHAR(64) NOT NULL,
  "browser_hash" VARCHAR(64) NOT NULL,
  "provider" VARCHAR(16) NOT NULL,
  "verifier" VARCHAR(128) NOT NULL,
  "nonce" VARCHAR(128) NOT NULL,
  "purpose" VARCHAR(8) NOT NULL,
  "return_to" VARCHAR(16) NOT NULL,
  "user_id" UUID,
  "session_id" UUID,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "consumed_at" TIMESTAMPTZ(6),
  CONSTRAINT "social_auth_attempts_pkey" PRIMARY KEY ("state_hash")
);
CREATE INDEX "social_auth_attempts_expires_at_idx" ON "social_auth_attempts"("expires_at");
