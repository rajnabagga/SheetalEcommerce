ALTER TYPE "shipment_status" ADD VALUE 'CANCELLED';

ALTER TABLE "shipments"
ADD COLUMN "provider" VARCHAR(40) NOT NULL DEFAULT 'MANUAL',
ADD COLUMN "provider_idempotency_key" VARCHAR(120),
ADD COLUMN "provider_order_id" VARCHAR(120),
ADD COLUMN "provider_shipment_id" VARCHAR(120),
ADD COLUMN "courier_company_id" INTEGER,
ADD COLUMN "package_weight" DECIMAL(8,3),
ADD COLUMN "package_length" DECIMAL(8,2),
ADD COLUMN "package_breadth" DECIMAL(8,2),
ADD COLUMN "package_height" DECIMAL(8,2),
ADD COLUMN "pickup_scheduled_at" TIMESTAMPTZ(6),
ADD COLUMN "pickup_token" VARCHAR(180);

CREATE UNIQUE INDEX "shipments_provider_order_id_key"
ON "shipments"("provider_order_id");

CREATE UNIQUE INDEX "shipments_provider_idempotency_key_key"
ON "shipments"("provider_idempotency_key");

CREATE UNIQUE INDEX "shipments_provider_shipment_id_key"
ON "shipments"("provider_shipment_id");

CREATE INDEX "shipments_provider_status_created_at_idx"
ON "shipments"("provider", "status", "created_at");

CREATE TABLE "shipment_tracking_events" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "provider_event_id" VARCHAR(128) NOT NULL,
    "status" VARCHAR(120),
    "description" VARCHAR(1000),
    "occurred_at" TIMESTAMPTZ(6),
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shipment_tracking_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "shipment_tracking_events_provider_event_id_key"
ON "shipment_tracking_events"("provider_event_id");

CREATE INDEX "shipment_tracking_events_shipment_id_occurred_at_idx"
ON "shipment_tracking_events"("shipment_id", "occurred_at");

ALTER TABLE "shipment_tracking_events"
ADD CONSTRAINT "shipment_tracking_events_shipment_id_fkey"
FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "returns"
ADD COLUMN "provider" VARCHAR(40),
ADD COLUMN "provider_idempotency_key" VARCHAR(120),
ADD COLUMN "provider_order_id" VARCHAR(120),
ADD COLUMN "provider_shipment_id" VARCHAR(120),
ADD COLUMN "provider_location_id" VARCHAR(80),
ADD COLUMN "tracking_number" VARCHAR(180),
ADD COLUMN "tracking_url" TEXT,
ADD COLUMN "pickup_scheduled_at" TIMESTAMPTZ(6),
ADD COLUMN "package_weight" DECIMAL(8,3),
ADD COLUMN "package_length" DECIMAL(8,2),
ADD COLUMN "package_breadth" DECIMAL(8,2),
ADD COLUMN "package_height" DECIMAL(8,2);

CREATE UNIQUE INDEX "returns_provider_order_id_key"
ON "returns"("provider_order_id");

CREATE UNIQUE INDEX "returns_provider_idempotency_key_key"
ON "returns"("provider_idempotency_key");

CREATE UNIQUE INDEX "returns_provider_shipment_id_key"
ON "returns"("provider_shipment_id");

CREATE INDEX "returns_provider_status_created_at_idx"
ON "returns"("provider", "status", "created_at");

CREATE TABLE "return_tracking_events" (
    "id" UUID NOT NULL,
    "return_request_id" UUID NOT NULL,
    "provider_event_id" VARCHAR(128) NOT NULL,
    "status" VARCHAR(120),
    "description" VARCHAR(1000),
    "occurred_at" TIMESTAMPTZ(6),
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "return_tracking_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "return_tracking_events_provider_event_id_key"
ON "return_tracking_events"("provider_event_id");

CREATE INDEX "return_tracking_events_return_request_id_occurred_at_idx"
ON "return_tracking_events"("return_request_id", "occurred_at");

ALTER TABLE "return_tracking_events"
ADD CONSTRAINT "return_tracking_events_return_request_id_fkey"
FOREIGN KEY ("return_request_id") REFERENCES "returns"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
