import { ManagedText } from "@/components/storefront/managed-text";
import { PageIntro } from "@/components/storefront/page-intro";

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="The important details"
        title="Privacy, with care."
        description="A plain-language overview of how a live Sheetal store should handle personal information."
        breadcrumbs={[{ label: "Privacy policy" }]}
      />
      <ManagedText
        slug="privacy-center"
        fallback={
          <p className="mt-7 text-sm text-[#77776f]">
            This page has not been published yet.
          </p>
        }
      />
    </div>
  );
}
