import assert from "node:assert/strict";
import { test } from "node:test";
import { ShipmentStatus } from "@prisma/client";
import {
  mapShiprocketReturnStatus,
  mapShiprocketStatus,
  parseShiprocketWebhook,
} from "./shiprocket-tracking.js";

test("Shiprocket tracking statuses map to allowed local shipment statuses", () => {
  assert.equal(mapShiprocketStatus("OUT FOR DELIVERY"), ShipmentStatus.IN_TRANSIT);
  assert.equal(mapShiprocketStatus("DELIVERED"), ShipmentStatus.DELIVERED);
  assert.equal(mapShiprocketStatus("RTO DELIVERED"), ShipmentStatus.RETURNED);
  assert.equal(mapShiprocketStatus("CANCELED"), ShipmentStatus.CANCELLED);
  assert.equal(mapShiprocketStatus("new provider state"), null);
});

test("tracking webhook event IDs are stable and stored payload omits unrelated customer data", () => {
  const rawBody = Buffer.from(
    JSON.stringify({
      awb: "awb-12",
      current_status: "IN TRANSIT",
      shipment_id: 123,
      customer_phone: "private",
    }),
  );
  const event = parseShiprocketWebhook(JSON.parse(rawBody.toString()), rawBody);
  const duplicate = parseShiprocketWebhook(JSON.parse(rawBody.toString()), rawBody);

  assert.equal(event.providerEventId, duplicate.providerEventId);
  assert.equal(event.awb, "awb-12");
  assert.deepEqual(event.safePayload, {
    awb: "awb-12",
    providerShipmentId: "123",
    status: "IN TRANSIT",
    description: "IN TRANSIT",
    occurredAt: null,
  });
  assert.equal(mapShiprocketReturnStatus("RETURN DELIVERED"), "RECEIVED");
});
