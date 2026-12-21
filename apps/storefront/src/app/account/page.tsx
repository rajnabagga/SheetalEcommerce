import { redirect } from "next/navigation";

export default async function AccountRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ social?: string | string[] }>;
}) {
  const { social } = await searchParams;
  redirect(
    typeof social === "string"
      ? `/my-account/profile?social=${encodeURIComponent(social)}`
      : "/my-account",
  );
}
