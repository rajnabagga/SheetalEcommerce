import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Sparkles } from "lucide-react";

export function HeroSection() {
  return (
    <section className="mx-auto grid max-w-[1440px] gap-8 px-5 pb-12 pt-8 sm:px-8 sm:pb-16 sm:pt-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14 lg:px-12 lg:pb-20 lg:pt-14">
      <div className="flex flex-col justify-center py-4 sm:py-8 lg:py-10">
        <p className="mb-5 flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.2em] text-[#927258]">
          <Sparkles size={14} strokeWidth={1.5} />A softer kind of everyday
        </p>
        <h1 className="max-w-[590px] font-[var(--font-heading)] text-[clamp(3.35rem,8vw,6.45rem)] leading-[0.94] tracking-[-0.055em] text-[#35483a]">
          Good things,
          <br />
          <span className="italic">well worn.</span>
        </h1>
        <p className="mt-6 max-w-[370px] text-sm leading-7 text-[#77776f]">
          Thoughtful pieces for wherever the day takes you. Made to feel like you, only
          a little more at ease.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <Link
            className="inline-flex h-12 items-center justify-center gap-3 bg-[#35483a] px-6 text-[10px] font-medium uppercase tracking-[0.14em] text-white transition-colors hover:bg-[#26372a]"
            href="/products"
          >
            Find your favorites <ArrowRight size={15} />
          </Link>
          <Link
            className="inline-flex h-12 items-center gap-2 px-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[#55574f] transition-colors hover:text-[#a36e4d]"
            href="/about"
          >
            A little about us <ArrowDown size={13} />
          </Link>
        </div>
        <p className="mt-12 hidden items-center gap-3 text-[11px] text-[#898980] sm:flex lg:mt-[72px]">
          <span className="flex size-8 items-center justify-center rounded-full border border-[#d6d3c9]">
            <ArrowDown size={13} />
          </span>
          Made for the in-between moments
        </p>
      </div>
      <div className="relative min-h-[340px] overflow-hidden bg-[#e7e1d5] sm:min-h-[480px] lg:min-h-[600px]">
        <Image
          src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1600&q=90"
          alt="Friends enjoying a sunny afternoon in relaxed everyday outfits"
          fill
          priority
          sizes="(max-width: 1024px) 100vw, 58vw"
          className="object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#1f251f]/40 via-transparent to-transparent" />
        <div className="absolute bottom-6 left-6 right-6 flex items-end justify-between text-white sm:bottom-8 sm:left-8 sm:right-8">
          <div>
            <p className="text-[9px] uppercase tracking-[0.2em] text-white/80">
              The easy days edit
            </p>
            <p className="mt-1 font-[var(--font-heading)] text-2xl italic sm:text-3xl">
              Spring, in your own time.
            </p>
          </div>
          <Link
            href="/products"
            aria-label="Shop the easy days edit"
            className="flex size-11 shrink-0 items-center justify-center rounded-full border border-white/65 transition-colors hover:bg-white hover:text-[#35483a]"
          >
            <ArrowUpRight size={18} />
          </Link>
        </div>
        <div className="absolute right-5 top-5 flex size-[76px] flex-col items-center justify-center rounded-full bg-[#f7f4ed]/90 text-center text-[#35483a] sm:right-7 sm:top-7">
          <span className="font-[var(--font-heading)] text-[22px] leading-none">
            10%
          </span>
          <span className="mt-1 text-[7px] font-medium uppercase tracking-[0.12em]">
            off your
            <br />
            first order
          </span>
        </div>
      </div>
    </section>
  );
}
