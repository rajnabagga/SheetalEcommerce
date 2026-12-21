import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function StorySection() {
  return (
    <section className="grid min-h-[440px] grid-cols-1 bg-[#e9e5db] sm:grid-cols-2">
      <div className="relative min-h-[340px] overflow-hidden sm:min-h-[520px]">
        <Image
          src="https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=1400&q=85"
          alt="A relaxed, layered outfit in a warm, natural setting"
          fill
          sizes="(max-width: 640px) 100vw, 50vw"
          className="object-cover object-center"
        />
      </div>
      <div className="flex flex-col items-start justify-center px-7 py-12 sm:px-10 lg:px-[12%] lg:py-16">
        <p className="mb-4 text-[10px] font-medium uppercase tracking-[0.2em] text-[#927258]">
          From our kind of everyday
        </p>
        <h2 className="max-w-[440px] font-[var(--font-heading)] text-[42px] leading-[1.06] tracking-[-0.04em] text-[#35483a] sm:text-[52px]">
          For the plans you make, and the ones you don’t.
        </h2>
        <p className="mt-5 max-w-[390px] text-sm leading-7 text-[#73746c]">
          We believe getting dressed shouldn’t be the hard part. So we make thoughtful,
          easy-to-love things that feel right from the very first wear.
        </p>
        <Link
          className="mt-7 inline-flex items-center gap-3 border-b border-[#919589] pb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-[#42463e] transition-colors hover:border-[#35483a] hover:text-[#35483a]"
          href="/about"
        >
          Get to know Sheetal <ArrowRight size={14} />
        </Link>
      </div>
    </section>
  );
}
