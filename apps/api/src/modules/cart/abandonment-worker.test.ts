import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "../../lib/prisma.js";
import { abandonmentSettings, abandonmentSettingsSchema } from "./abandonment-settings.js";
import { runAbandonmentSweep } from "./abandonment-worker.js";

test("cart reminder settings preserve legacy values and validate unique delays", () => {
  assert.deepEqual(abandonmentSettings(null), { enabled: false, delayHours: [24] });
  assert.deepEqual(abandonmentSettings({ enabled: true, delayHours: 2 }), { enabled: true, delayHours: [2] });
  assert.deepEqual(abandonmentSettings({ enabled: true, delayHours: [24, 1] }), { enabled: true, delayHours: [1, 24] });
  for (const delayHours of [[], [0], [721], [1.5], [1, 1]]) {
    assert.equal(abandonmentSettingsSchema.safeParse({ enabled: true, delayHours }).success, false);
  }
});

test("reminders send at configured thresholds, skip missed times, and do not retry failed deliveries", async () => {
  const keys = ["EMAIL_PROVIDER", "RESEND_API_KEY", "EMAIL_FROM", "STOREFRONT_URL"] as const;
  const env = new Map(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    EMAIL_PROVIDER: "resend", RESEND_API_KEY: "test-key",
    EMAIL_FROM: "sender@example.invalid", STOREFRONT_URL: "https://shop.example.invalid",
  });
  const original = {
    setting: prisma.storeSetting.findUnique,
    query: prisma.$queryRaw,
    snapshot: prisma.abandonedCartSnapshot.findUnique,
    subscription: prisma.newsletterSubscription.findUnique,
    variants: prisma.productVariant.findMany,
    update: prisma.abandonedCartDelivery.update,
    fetch: globalThis.fetch,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  const subscriptionId = "00000000-0000-4000-8000-000000000002";
  const variantId = "00000000-0000-4000-8000-000000000003";
  const requestedAt = new Date("2025-01-01T00:00:00Z");
  const claimed = new Set<number>();
  const delays = [1, 24, 48, 72];
  let failed = false;
  let sends = 0;
  let changedAt = new Date(Date.now() - 3_590_000);
  let body: { html: string; text: string } | undefined;
  const statuses: string[] = [];
  Reflect.set(prisma.storeSetting, "findUnique", async () => ({ value: { enabled: true, delayHours: delays } }));
  Reflect.set(prisma, "$queryRaw", async (query: TemplateStringsArray, ...values: unknown[]) => {
    if (query.join("").includes("INSERT INTO")) {
      const delay = values[1] as number;
      if (claimed.has(delay)) return [];
      claimed.add(delay);
      return [{ id: "00000000-0000-4000-8000-000000000004" }];
    }
    const delay = delays.filter((hours) => changedAt.getTime() <= Date.now() - hours * 3_600_000).at(-1);
    return delay === undefined || [...claimed].some((hours) => hours >= delay)
      ? []
      : [{ userId, revision: 1, subscriptionId, subscriptionRequestedAt: requestedAt, delayHours: delay }];
  });
  Reflect.set(prisma.abandonedCartSnapshot, "findUnique", async () => ({
    revision: 1, changedAt,
    items: [{ variantId, quantity: 1 }],
    user: { email: "buyer@example.invalid", emailVerifiedAt: requestedAt, status: "ACTIVE", deletedAt: null, roles: [{ role: { key: "CUSTOMER" } }] },
  }));
  Reflect.set(prisma.newsletterSubscription, "findUnique", async () => ({
    status: "SUBSCRIBED", email: "buyer@example.invalid", requestedAt,
  }));
  Reflect.set(prisma.productVariant, "findMany", async () => [{
    product: { name: "Test & dress", slug: "old-slug", urlSlug: "dress", categories: [] },
  }]);
  Reflect.set(prisma.abandonedCartDelivery, "update", async ({ data }: { data: { status: string } }) => {
    statuses.push(data.status);
  });
  globalThis.fetch = async (input, init) => {
    assert.equal(input, "https://api.resend.com/emails");
    sends++;
    body = JSON.parse(String(init?.body)) as typeof body;
    return Response.json({}, { status: failed ? 503 : 200 });
  };
  try {
    await runAbandonmentSweep();
    assert.equal(sends, 0);
    changedAt = new Date(Date.now() - 25 * 3_600_000);
    await Promise.all([runAbandonmentSweep(), runAbandonmentSweep()]);
    assert.equal(sends, 1);
    assert.deepEqual([...claimed], [24]);
    assert.deepEqual(statuses, ["SENT"]);
    assert.match(body!.html, /Test &amp; dress/);
    assert.match(body!.text, /newsletter\/unsubscribe#/);
    await runAbandonmentSweep();
    assert.equal(sends, 1);

    changedAt = new Date(Date.now() - 49 * 3_600_000);
    failed = true;
    await runAbandonmentSweep();
    await runAbandonmentSweep();
    assert.equal(sends, 2);
    assert.deepEqual([...claimed], [24, 48]);
    assert.deepEqual(statuses, ["SENT", "FAILED"]);
    failed = false;
    changedAt = new Date(Date.now() - 73 * 3_600_000);
    await runAbandonmentSweep();
    assert.equal(sends, 3);
    assert.deepEqual([...claimed], [24, 48, 72]);
  } finally {
    Reflect.set(prisma.storeSetting, "findUnique", original.setting);
    Reflect.set(prisma, "$queryRaw", original.query);
    Reflect.set(prisma.abandonedCartSnapshot, "findUnique", original.snapshot);
    Reflect.set(prisma.newsletterSubscription, "findUnique", original.subscription);
    Reflect.set(prisma.productVariant, "findMany", original.variants);
    Reflect.set(prisma.abandonedCartDelivery, "update", original.update);
    globalThis.fetch = original.fetch;
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
