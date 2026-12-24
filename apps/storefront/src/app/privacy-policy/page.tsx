import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/storefront/page-intro";

export const metadata: Metadata = {
  title: "Privacy Policy | Sheetal Ecommerce",
  description: "How Sheetal Ecommerce handles personal information.",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="The important details"
        title="Privacy policy"
        description="How Sheetal Ecommerce handles your personal information."
        breadcrumbs={[{ label: "Privacy policy" }]}
      />
      <div className="mt-7 space-y-7 text-sm leading-7 text-[#77776f]">
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Information we collect</h2>
          <p className="mt-2">
            We collect information you provide when you register, place an order, or contact us.
            This may include your name, email address, phone number, delivery address, account
            details, and order and payment information. Payment details are handled by the
            relevant payment provider.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Facebook Login</h2>
          <p className="mt-2">
            If you choose Facebook Login, Facebook may provide your name, email address, and
            public profile information, depending on what is available and the permissions you
            grant. We use this information to help identify your account and provide sign-in.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">How we use information</h2>
          <p className="mt-2">
            We use information to manage accounts, process payments and orders, arrange delivery,
            provide customer support, protect the store, and meet applicable legal obligations.
            We may also use it to communicate with you about your orders or, where you have
            chosen to receive them, updates from the store.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Cookies and similar storage</h2>
          <p className="mt-2">
            We use cookies and browser storage to support features such as sign-in, security,
            and shopping preferences. Your browser settings can control cookies, although
            disabling them may prevent some features from working.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Third-party services</h2>
          <p className="mt-2">
            We may share information needed to provide our services with providers such as
            payment processors, delivery partners, hosting services, and login providers.
            These providers handle information under their own applicable policies.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Security and retention</h2>
          <p className="mt-2">
            We use security measures intended to protect personal information, but no method
            of storage or transmission is completely secure. We retain information for as long
            as needed to provide our services and for applicable legal, accounting, or other
            legitimate requirements.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Your rights and choices</h2>
          <p className="mt-2">
            You may contact us to request access to, correction of, or deletion of your personal
            information, subject to applicable law. You may also ask about your choices concerning
            communications. We may need to verify your identity before acting on a request.
            See our{" "}
            <Link href="/data-deletion" className="underline hover:text-[#35483a]">data deletion page</Link>
            {" "}for deletion instructions.
          </p>
        </section>
        <section>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">Contact us</h2>
          <p className="mt-2">
            For privacy questions or requests, email{" "}
            <a href="mailto:rajanb4me@gmail.com" className="break-all underline hover:text-[#35483a]">
              rajanb4me@gmail.com
            </a>.
          </p>
        </section>
      </div>
    </div>
  );
}
