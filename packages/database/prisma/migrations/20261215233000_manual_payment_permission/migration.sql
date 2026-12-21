INSERT INTO "permissions" ("id", "key", "description", "updated_at")
VALUES (gen_random_uuid(), 'payments.record', 'Record payments received outside the platform.', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "updated_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" = 'ADMIN' AND p."key" = 'payments.record'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
