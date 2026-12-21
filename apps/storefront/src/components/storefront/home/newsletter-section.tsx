import { NewsletterSignup } from "@/components/storefront/newsletter-signup";

export function NewsletterSection() {
  return (
    <section className="bg-[#35483a] px-5 py-16 text-center text-[#fffdf8] sm:px-8 sm:py-20">
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-[#c5cabb]">
        A note from us, now and then
      </p>
      <h2 className="mt-4 font-[var(--font-heading)] text-[40px] leading-tight tracking-[-0.035em] sm:text-[50px]">
        The good things, first.
      </h2>
      <p className="mx-auto mt-3 max-w-[390px] text-sm leading-7 text-white/70">
        New things, little rituals, and the occasional note just because.
      </p>
      <NewsletterSignup />
      <p className="mt-4 text-[10px] text-white/50">
        No noise, promise. Unsubscribe whenever.
      </p>
    </section>
  );
}
