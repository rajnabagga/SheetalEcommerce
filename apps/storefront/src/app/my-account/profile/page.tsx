import { AccountPageTitle } from "@/components/storefront/account-page-title";
import { MobileAuthForm } from "@/components/storefront/mobile-auth-form";
import { ProfileDetails } from "@/components/storefront/profile-details";
import { SocialAuthButtons } from "@/components/storefront/social-auth-buttons";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ social?: string | string[] }>;
}) {
  const { social } = await searchParams;
  return (
    <div className="space-y-8">
      <AccountPageTitle>Profile</AccountPageTitle>
      <ProfileDetails />
      <section className="border border-[#e5e2da] bg-white p-5 sm:p-7">
        <h3 className="text-xl font-semibold text-[#111]">Link a social account</h3>
        <p className="mb-5 mt-2 text-sm text-[#6b7280]">
          Link Google or Facebook to sign in to this account faster.
        </p>
        <SocialAuthButtons
          mode="link"
          result={typeof social === "string" ? social : undefined}
        />
      </section>
      <section className="border border-[#e5e2da] bg-white p-5 sm:p-7">
        <h3 className="text-xl font-semibold text-[#111]">Link a mobile number</h3>
        <p className="mb-5 mt-2 text-sm text-[#6b7280]">
          Verify your mobile number to use it for checkout sign-in.
        </p>
        <MobileAuthForm mode="link" />
      </section>
    </div>
  );
}
