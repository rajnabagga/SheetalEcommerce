import assert from "node:assert/strict";
import { test } from "node:test";
import { ShiprocketProvider } from "./shiprocket.provider.js";

test("Shiprocket serviceability authenticates once and returns normalized courier rates", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/auth/login")) {
      return new Response(JSON.stringify({ token: "short-lived-token" }), {
        status: 200,
      });
    }
    return new Response(
      JSON.stringify({
        data: {
          available_courier_companies: [
            {
              courier_company_id: 24,
              courier_name: "Courier A",
              rate: 87.5,
              estimated_delivery_days: "3",
            },
            { courier_name: "Malformed entry" },
          ],
        },
      }),
      { status: 200 },
    );
  };
  const provider = new ShiprocketProvider(
    { email: "api@example.com", password: "secret", pickupLocation: "main" },
    fetcher,
  );
  const input = {
    pickupPostcode: "110001",
    deliveryPostcode: "560001",
    weight: 1.25,
    cod: false,
  };
  const result = await provider.checkServiceability(input);
  await provider.checkServiceability(input);

  assert.deepEqual(result, [
    {
      courierCompanyId: 24,
      name: "Courier A",
      rate: 87.5,
      estimatedDeliveryDays: "3",
      pickupAvailable: null,
    },
  ]);
  assert.equal(requests.filter(({ url }) => url.endsWith("/auth/login")).length, 1);
  assert.match(requests[1].url, /pickup_postcode=110001/);
  assert.equal(
    requests[1].init?.headers &&
      new Headers(requests[1].init.headers).get("Authorization"),
    "Bearer short-lived-token",
  );
});

test("Shiprocket provider errors are sanitized instead of returning provider response bodies", async () => {
  const fetcher: typeof fetch = async (input) =>
    String(input).endsWith("/auth/login")
      ? new Response(JSON.stringify({ token: "short-lived-token" }), { status: 200 })
      : new Response(JSON.stringify({ message: "private account details" }), {
          status: 422,
        });
  const provider = new ShiprocketProvider(
    { email: "api@example.com", password: "secret", pickupLocation: "main" },
    fetcher,
  );

  await assert.rejects(
    provider.createForwardOrder({ order_id: "ST-ORDER-1" }),
    (error: unknown) => {
      assert.equal(
        (error as { code: string }).code,
        "SHIPPING_PROVIDER_REQUEST_FAILED",
      );
      assert.equal(String(error).includes("private account details"), false);
      return true;
    },
  );
});

test("Shiprocket retries once with a fresh token after an expired-token response", async () => {
  let loginCount = 0;
  const authorizationHeaders: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/auth/login")) {
      loginCount += 1;
      return new Response(JSON.stringify({ token: `token-${loginCount}` }), {
        status: 200,
      });
    }
    authorizationHeaders.push(new Headers(init?.headers).get("Authorization") ?? "");
    if (authorizationHeaders.length === 1) {
      return new Response(JSON.stringify({ message: "expired" }), { status: 401 });
    }
    return new Response(JSON.stringify({ status: 200, data: {} }), { status: 200 });
  };
  const provider = new ShiprocketProvider(
    { email: "api@example.com", password: "secret", pickupLocation: "main" },
    fetcher,
  );

  await provider.checkServiceability({
    pickupPostcode: "110001",
    deliveryPostcode: "560001",
    weight: 1,
    cod: false,
  });

  assert.equal(loginCount, 2);
  assert.deepEqual(authorizationHeaders, ["Bearer token-1", "Bearer token-2"]);
});

test("Shiprocket order, AWB, pickup, tracking and cancellation payloads map to local fields", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/auth/login")) {
      return new Response(JSON.stringify({ token: "short-lived-token" }), {
        status: 200,
      });
    }
    if (url.endsWith("/orders/create/adhoc")) {
      return new Response(JSON.stringify({ order_id: 501, shipment_id: 601 }), {
        status: 200,
      });
    }
    if (url.endsWith("/courier/assign/awb")) {
      return new Response(
        JSON.stringify({
          response: {
            data: {
              awb_code: "awb-501",
              courier_name: "Courier A",
              courier_company_id: 24,
              etd: "3 days",
            },
          },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/courier/generate/pickup")) {
      return new Response(
        JSON.stringify({
          pickup_status: 1,
          response: {
            pickup_scheduled_date: "2026-12-03 12:00:00",
            pickup_token_number: "pickup-1",
          },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/courier/track/awb/awb-501")) {
      return new Response(
        JSON.stringify({
          tracking_data: {
            shipment_track: [{ current_status: "IN TRANSIT" }],
            shipment_track_activities: [
              { activity: "Picked up", location: "Delhi", date: "2026-12-02" },
            ],
          },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ status: 200 }), { status: 200 });
  };
  const provider = new ShiprocketProvider(
    { email: "api@example.com", password: "secret", pickupLocation: "main" },
    fetcher,
  );

  assert.deepEqual(await provider.createForwardOrder({ order_id: "ST-ORDER-501" }), {
    orderId: "501",
    shipmentId: "601",
  });
  assert.deepEqual(await provider.assignAwb("601", 24), {
    awbCode: "awb-501",
    courierName: "Courier A",
    courierCompanyId: 24,
    etd: "3 days",
  });
  assert.deepEqual(await provider.schedulePickup("601"), {
    scheduledAt: "2026-12-03 12:00:00",
    pickupToken: "pickup-1",
    status: 1,
  });
  assert.deepEqual(await provider.trackByAwb("awb-501"), {
    currentStatus: "IN TRANSIT",
    scans: [
      {
        status: "Picked up",
        description: "Delhi",
        occurredAt: "2026-12-02",
      },
    ],
  });
  await provider.cancelShipment({ providerOrderId: "501", awb: "awb-501" });

  const assignRequest = requests.find(({ url }) => url.endsWith("/courier/assign/awb"));
  assert.deepEqual(JSON.parse(String(assignRequest?.init?.body)), {
    shipment_id: 601,
    courier_id: 24,
  });
  const pickupRequest = requests.find(({ url }) =>
    url.endsWith("/courier/generate/pickup"),
  );
  assert.deepEqual(JSON.parse(String(pickupRequest?.init?.body)), {
    shipment_id: [601],
  });
  const cancelRequest = requests.find(({ url }) =>
    url.endsWith("/orders/cancel/shipment/awbs"),
  );
  assert.deepEqual(JSON.parse(String(cancelRequest?.init?.body)), {
    awbs: ["awb-501"],
  });
});
