import { ManagedText } from "@/components/storefront/managed-text";
import { AccountPageTitle } from "@/components/storefront/account-page-title";

export default function AccountPrivacyPage() {
  return (
    <div>
      <AccountPageTitle>Privacy Center</AccountPageTitle>
      <div className="mt-7 max-w-3xl">
        <ManagedText
          slug="privacy-center"
          fallback={
            <p className="text-sm text-[#6b7280]">
              This page has not been published yet.
            </p>
          }
        />
      </div>
    </div>
  );
}
