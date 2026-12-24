import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/storefront/page-intro";

export const metadata: Metadata = {
  title: "Data Deletion | Sheetal Ecommerce",
  description: "How to request deletion of your Sheetal Ecommerce account and personal data.",
};

export default function DataDeletionPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="The important details"
        title="Request data deletion"
        description="How to request deletion of your Sheetal Ecommerce account and personal data."
        breadcrumbs={[{ label: "Data deletion" }]}
      />
      <div className="mt-7 space-y-7 text-sm leading-7 text-[#77776f]">
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">How to make a request</h2>
          <p className="mt-2">
            Email{" "}
            <a href="mailto:rajanb4me@gmail.com" className="break-all underline hover:text-[#35483a]">
              rajanb4me@gmail.com
            </a>{" "}
            with your registered email address and a request to delete your account and personal
            data. Please do not include passwords or payment card details.
          </p>
          <p className="mt-2">
            We may ask for information needed to verify your identity before processing your request.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Records we may retain</h2>
          <p className="mt-2">
            Certain transaction records may need to be retained where required by applicable law.
          </p>
          <p className="mt-2">
            For more information about how we handle personal information, see our{" "}
            <Link href="/privacy-policy" className="underline hover:text-[#35483a]">privacy policy</Link>.
          </p>
        </section>
      </div>
    </div>
  );
}
