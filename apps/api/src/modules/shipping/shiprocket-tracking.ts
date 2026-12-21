import { createHash } from "node:crypto";
import { ShipmentStatus } from "@prisma/client";

type JsonRecord = Record<string, unknown>;

const record = (value: unknown): JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export function mapShiprocketStatus(value: string | null): ShipmentStatus | null {
  const status = value?.trim().toUpperCase().replace(/[_-]+/g, " ");
  if (!status) return null;
  if (
    ["NEW", "PICKUP QUEUED", "PICKUP SCHEDULED", "PICKUP GENERATED"].includes(status)
  ) {
    return ShipmentStatus.PROCESSING;
  }
  if (["SHIPPED", "PICKED UP", "HANDED OVER TO COURIER"].includes(status)) {
    return ShipmentStatus.SHIPPED;
  }
  if (
    [
      "IN TRANSIT",
      "OUT FOR DELIVERY",
      "REACHED DESTINATION HUB",
      "DELIVERY DELAYED",
      "UNDELIVERED",
    ].includes(status)
  ) {
    return ShipmentStatus.IN_TRANSIT;
  }
  if (["DELIVERED", "PARTIAL DELIVERED"].includes(status)) {
    return ShipmentStatus.DELIVERED;
  }
  if (["RETURNED", "RTO DELIVERED", "RETURN DELIVERED"].includes(status)) {
    return ShipmentStatus.RETURNED;
  }
  if (
    ["PICKUP EXCEPTION", "PICKUP ERROR", "LOST", "DAMAGED", "EXCEPTION"].includes(
      status,
    )
  ) {
    return ShipmentStatus.EXCEPTION;
  }
  if (["CANCELED", "CANCELLED"].includes(status)) {
    return ShipmentStatus.CANCELLED;
  }
  return null;
}

export function parseShiprocketWebhook(payload: unknown, rawBody: Buffer) {
  const root = record(payload);
  const awb =
    text(root.awb) ??
    text(root.awb_code) ??
    text(root.tracking_number) ??
    text(root.return_awb);
  const status =
    text(root.current_status) ?? text(root.shipment_status) ?? text(root.status);
  const occurredAt = text(root.current_timestamp) ?? text(root.updated_at);
  const description =
    text(root.current_status) ?? text(root.status) ?? text(root.activity);
  const providerShipmentId =
    root.shipment_id === undefined || root.shipment_id === null
      ? null
      : String(root.shipment_id);

  return {
    providerEventId: createHash("sha256").update(rawBody).digest("hex"),
    awb,
    providerShipmentId,
    status,
    mappedStatus: mapShiprocketStatus(status),
    description,
    occurredAt:
      occurredAt && !Number.isNaN(Date.parse(occurredAt)) ? new Date(occurredAt) : null,
    safePayload: {
      awb,
      providerShipmentId,
      status,
      description,
      occurredAt,
    },
  };
}

export function mapShiprocketReturnStatus(value: string | null) {
  const status = value?.trim().toUpperCase().replace(/[_-]+/g, " ");
  if (["RETURN DELIVERED", "RTO DELIVERED", "DELIVERED"].includes(status ?? "")) {
    return "RECEIVED" as const;
  }
  return null;
}
