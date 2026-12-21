import { Mail, MessageCircle, Phone } from "lucide-react";
import { ContactForm } from "@/components/storefront/contact-form";
import { PageIntro } from "@/components/storefront/page-intro";

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-[1180px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="A real person, just a note away"
        title="We’re here to help."
        description="A question about a piece, an order, or anything else? We’d love to hear from you."
        breadcrumbs={[{ label: "Contact" }]}
      />
      <div className="mt-9 grid gap-8 lg:grid-cols-[1fr_0.85fr] lg:gap-16">
        <section className="border border-[#e9e6de] bg-white p-5 sm:p-8">
          <h2 className="mb-6 font-[var(--font-heading)] text-2xl text-[#35483a]">
            Send us a note
          </h2>
          <ContactForm />
        </section>
        <aside className="space-y-4">
          <section className="border border-[#e9e6de] bg-[#f4f2ec] p-5 sm:p-6">
            <p className="text-[10px] font-medium uppercase tracking-[0.15em] text-[#927258]">
              The little details
            </p>
            <h2 className="mt-2 font-[var(--font-heading)] text-2xl text-[#35483a]">
              We usually reply within one working day.
            </h2>
          </section>
          <a
            className="flex items-start gap-4 border border-[#e9e6de] bg-white p-5 transition-colors hover:border-[#9ba391]"
            href="mailto:hello@sheetal.store"
          >
            <Mail size={18} className="mt-0.5 text-[#687661]" />
            <span>
              <span className="block text-xs font-medium text-[#35483a]">Email</span>
              <span className="mt-1 block text-sm text-[#77776f]">
                hello@sheetal.store
              </span>
            </span>
          </a>
          <a
            className="flex items-start gap-4 border border-[#e9e6de] bg-white p-5 transition-colors hover:border-[#9ba391]"
            href="tel:+911234567890"
          >
            <Phone size={18} className="mt-0.5 text-[#687661]" />
            <span>
              <span className="block text-xs font-medium text-[#35483a]">Call</span>
              <span className="mt-1 block text-sm text-[#77776f]">
                +91 12345 67890 · Mon–Fri
              </span>
            </span>
          </a>
          <div className="flex items-start gap-4 border border-[#e9e6de] bg-white p-5">
            <MessageCircle size={18} className="mt-0.5 text-[#687661]" />
            <span>
              <span className="block text-xs font-medium text-[#35483a]">
                Order question?
              </span>
              <span className="mt-1 block text-sm text-[#77776f]">
                Include your order number and we’ll look into it.
              </span>
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
