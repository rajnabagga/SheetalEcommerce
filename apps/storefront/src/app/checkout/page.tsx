import { headers } from "next/headers";
import { CheckoutPage } from "@/components/storefront/checkout-page";

export default async function CheckoutRoute() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <CheckoutPage nonce={nonce} />;
}
