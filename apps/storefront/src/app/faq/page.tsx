import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageIntro } from "@/components/storefront/page-intro";

const faqs = [
  {
    question: "How long does delivery take?",
    answer:
      "Orders are usually dispatched within 1–2 working days. Delivery timing depends on your location; you’ll receive tracking details once your parcel is on its way.",
  },
  {
    question: "Is shipping free?",
    answer:
      "Standard shipping is complimentary on orders over ₹2,500. Shipping fees for smaller orders are shown before checkout.",
  },
  {
    question: "Can I return something?",
    answer:
      "Eligible pieces can be returned within 7 days of delivery, unused and in their original packaging. Contact us with your order number to get started.",
  },
  {
    question: "How do I find the right size?",
    answer:
      "Each clothing piece will have a size guide on its product page. If you’re between sizes or need a hand, send us a note and we’ll help you choose.",
  },
  {
    question: "How can I track my order?",
    answer:
      "Use the tracking link in your shipping email or enter your order number on our Track an order page. Live carrier updates will be available once shipping integration is connected.",
  },
  {
    question: "Which payment methods can I use?",
    answer:
      "Payment options will be displayed at checkout. This preview does not accept or process payments.",
  },
  {
    question: "Can I change or cancel my order?",
    answer:
      "Please contact us as soon as possible. We’ll do our best to help if your order has not yet been prepared for dispatch.",
  },
  {
    question: "How do I get in touch?",
    answer:
      "Write to hello@sheetal.store. We usually reply within one working day, Monday to Friday.",
  },
];

export default function FAQPage() {
  return (
    <div className="mx-auto max-w-[1000px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="The useful things"
        title="A few good answers."
        description="A little help with orders, delivery, returns, and finding your fit."
        breadcrumbs={[{ label: "FAQs" }]}
      />
      <div className="mt-8 divide-y divide-[#e9e6de] border-y border-[#e9e6de]">
        {faqs.map((faq) => (
          <details className="group py-5" key={faq.question}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-5 text-sm font-medium text-[#35483a]">
              {faq.question}
              <span className="text-lg font-light text-[#8b8b83] transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="max-w-[760px] pt-3 text-sm leading-7 text-[#77776f]">
              {faq.answer}
            </p>
          </details>
        ))}
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 bg-[#f0eee8] p-5 sm:p-6">
        <div>
          <h2 className="font-[var(--font-heading)] text-2xl text-[#35483a]">
            Still wondering?
          </h2>
          <p className="mt-1 text-sm text-[#77776f]">We’re happy to help.</p>
        </div>
        <Link
          className="inline-flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.13em] text-[#35483a] hover:text-[#a36e4d]"
          href="/contact"
        >
          Contact us <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
