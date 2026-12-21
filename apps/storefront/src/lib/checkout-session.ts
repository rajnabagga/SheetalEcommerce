import { z } from "zod";

export const checkoutSessionSchema = z.object({
  id: z.string().uuid(),
  email: z.email().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  roles: z.array(z.object({ role: z.object({ key: z.string() }) })),
});

export type CheckoutSession = z.infer<typeof checkoutSessionSchema>;

export function isCustomerCheckoutSession(session: CheckoutSession) {
  const roles = session.roles.map(({ role }) => role.key);
  return roles.includes("CUSTOMER") && !roles.includes("ADMIN");
}

export function isCustomerOrderSession(session: CheckoutSession) {
  // The orders endpoint can return all orders to roles with orders.read.
  return (
    isCustomerCheckoutSession(session) &&
    session.roles.every(({ role }) => role.key === "CUSTOMER")
  );
}

export function ordersBelongToCustomer(
  orders: { userId: string | null }[],
  session: CheckoutSession,
) {
  return orders.every((order) => order.userId === session.id);
}
