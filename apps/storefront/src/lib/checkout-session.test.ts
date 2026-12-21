import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkoutSessionSchema,
  isCustomerCheckoutSession,
  isCustomerOrderSession,
  ordersBelongToCustomer,
} from "./checkout-session";

test("checkout requires a customer session and rejects admin or incomplete sessions", () => {
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    email: "customer@example.test",
    firstName: null,
    lastName: null,
    phone: null,
  };
  const session = (keys: string[]) =>
    checkoutSessionSchema.parse({
      ...user,
      roles: keys.map((key) => ({ role: { key } })),
    });

  assert.equal(isCustomerCheckoutSession(session(["CUSTOMER"])), true);
  assert.equal(isCustomerCheckoutSession(session(["ADMIN"])), false);
  assert.equal(isCustomerCheckoutSession(session(["CUSTOMER", "ADMIN"])), false);
  assert.equal(isCustomerCheckoutSession(session([])), false);
  assert.equal(checkoutSessionSchema.safeParse(user).success, false);
});

test("customer order views reject privileged sessions and orders belonging to another user", () => {
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    email: null,
    firstName: null,
    lastName: null,
    phone: null,
  };
  const session = (keys: string[]) =>
    checkoutSessionSchema.parse({
      ...user,
      roles: keys.map((key) => ({ role: { key } })),
    });
  const customer = session(["CUSTOMER"]);
  assert.equal(isCustomerOrderSession(customer), true);
  assert.equal(isCustomerOrderSession(session(["CUSTOMER", "ADMIN"])), false);
  assert.equal(isCustomerOrderSession(session(["CUSTOMER", "STAFF"])), false);
  assert.equal(isCustomerOrderSession(session([])), false);
  assert.equal(ordersBelongToCustomer([{ userId: customer.id }], customer), true);
  assert.equal(
    ordersBelongToCustomer([{ userId: customer.id }, { userId: null }], customer),
    false,
  );
  assert.equal(ordersBelongToCustomer([{ userId: "another-user" }], customer), false);
});
