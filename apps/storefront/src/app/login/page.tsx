import { MobileLoginPage } from "@/components/storefront/mobile-login-page";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; reason?: string | string[]; social?: string | string[] }>;
}) {
  const { next, reason, social } = await searchParams;
  return <MobileLoginPage fromCheckout={next === "checkout"} existingSession={reason === "customer"} socialResult={typeof social === "string" ? social : undefined} />;
}
