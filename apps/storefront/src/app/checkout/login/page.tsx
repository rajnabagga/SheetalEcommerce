import { redirect } from "next/navigation";

export default async function CheckoutLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>;
}) {
  const { reason } = await searchParams;
  redirect(reason === "customer" ? "/login?next=checkout&reason=customer" : "/login?next=checkout");
}
