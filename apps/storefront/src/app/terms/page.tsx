import { ManagedText } from "@/components/storefront/managed-text";
import { termsSections } from "@/lib/legal-content";
import { PageIntro } from "@/components/storefront/page-intro";

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="The important details"
        title="Terms, made clear."
        description="A starting point for the terms that govern a live Sheetal storefront."
        breadcrumbs={[{ label: "Terms & conditions" }]}
      />
      <ManagedText
        slug="terms-of-use"
        fallback={
          <>
            <p className="mt-7 border-l-2 border-[#a36e4d] bg-[#f4f2ec] p-4 text-xs leading-6 text-[#6d6f66]">
              Preview copy only. These terms are not legal advice and must be reviewed
              for the business, its products, and its operating locations before launch.
            </p>
            <div className="mt-7 space-y-7">
              {termsSections.map((section) => (
                <section key={section.heading}>
                  <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">
                    {section.heading}
                  </h2>
                  <p className="mt-2 text-sm leading-7 text-[#77776f]">
                    {section.body}
                  </p>
                </section>
              ))}
            </div>
            <p className="mt-8 text-xs text-[#85857d]">Last updated: 2 December 2026</p>
          </>
        }
      />
    </div>
  );
}
