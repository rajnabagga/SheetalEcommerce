import { ManagedText } from "@/components/storefront/managed-text";
import { AccountPageTitle } from "@/components/storefront/account-page-title";
import { termsSections } from "@/lib/legal-content";

export default function AccountTermsPage() {
  return (
    <div>
      <AccountPageTitle>Terms Of Use</AccountPageTitle>
      <div className="mt-7 max-w-3xl">
        <ManagedText
          slug="terms-of-use"
          fallback={
            <div className="space-y-7">
              {termsSections.map((section) => (
                <section key={section.heading}>
                  <h3 className="text-lg font-semibold text-[#111]">
                    {section.heading}
                  </h3>
                  <p className="mt-2 text-sm leading-7 text-[#6b7280]">
                    {section.body}
                  </p>
                </section>
              ))}
              <p className="text-xs text-[#85857d]">Last updated: 2 December 2026</p>
            </div>
          }
        />
      </div>
    </div>
  );
}
