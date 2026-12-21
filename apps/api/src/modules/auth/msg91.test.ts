import assert from "node:assert/strict";
import { test } from "node:test";
import { sendMobileOtp, verifyMobileOtp } from "./msg91.js";

test("MSG91 sends OTP privately and accepts only explicit verification success", async () => {
  const previousKey = process.env.MSG91_AUTH_KEY;
  const previousTemplate = process.env.MSG91_TEMPLATE_ID;
  process.env.MSG91_AUTH_KEY = "test-key";
  process.env.MSG91_TEMPLATE_ID = "test-template";
  try {
    let response: unknown = { type: "success" };
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.host, "control.msg91.com");
      assert.equal(url.searchParams.get("mobile"), "919876543210");
      assert.equal(new Headers(init?.headers).get("authkey"), "test-key");
      return Response.json(response);
    };
    await sendMobileOtp("+919876543210", fetcher);
    assert.equal(await verifyMobileOtp("+919876543210", "123456", fetcher), true);
    response = { type: "error", message: "Invalid OTP" };
    assert.equal(await verifyMobileOtp("+919876543210", "123456", fetcher), false);
    response = { type: "success", code: "201" };
    assert.equal(await verifyMobileOtp("+919876543210", "123456", fetcher), false);
    response = { message: "ambiguous" };
    await assert.rejects(verifyMobileOtp("+919876543210", "123456", fetcher));
    response = { type: "error" };
    await assert.rejects(sendMobileOtp("+919876543210", fetcher));
    await assert.rejects(
      verifyMobileOtp("+919876543210", "123456", async () => {
        throw new Error("provider failed");
      }),
    );
    delete process.env.MSG91_AUTH_KEY;
    await assert.rejects(sendMobileOtp("+919876543210", fetcher));
  } finally {
    if (previousKey === undefined) delete process.env.MSG91_AUTH_KEY;
    else process.env.MSG91_AUTH_KEY = previousKey;
    if (previousTemplate === undefined) delete process.env.MSG91_TEMPLATE_ID;
    else process.env.MSG91_TEMPLATE_ID = previousTemplate;
  }
});
