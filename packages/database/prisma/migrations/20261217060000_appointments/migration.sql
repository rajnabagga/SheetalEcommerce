CREATE TYPE "appointment_status" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "submission_key" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "contact" VARCHAR(25) NOT NULL,
    "address" VARCHAR(1000) NOT NULL,
    "city" VARCHAR(120) NOT NULL,
    "pincode" VARCHAR(6) NOT NULL,
    "requirement" VARCHAR(5000) NOT NULL DEFAULT '',
    "status" "appointment_status" NOT NULL DEFAULT 'PENDING',
    "decided_at" TIMESTAMPTZ(6),
    "admin_email_recipient" VARCHAR(320),
    "admin_email_status" "notification_status" NOT NULL DEFAULT 'QUEUED',
    "admin_email_error" VARCHAR(100),
    "customer_email_status" "notification_status",
    "customer_email_error" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "appointments_submission_key_key" ON "appointments"("submission_key");
CREATE INDEX "appointments_status_created_at_idx" ON "appointments"("status", "created_at");
CREATE INDEX "appointments_created_at_idx" ON "appointments"("created_at");

INSERT INTO "permissions" ("id", "key", "description", "updated_at")
VALUES
    (gen_random_uuid(), 'appointments.read', 'View appointment requests and email delivery status.', CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'appointments.write', 'Accept or reject appointments and retry appointment emails.', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "updated_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" = 'ADMIN' AND p."key" IN ('appointments.read', 'appointments.write')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
