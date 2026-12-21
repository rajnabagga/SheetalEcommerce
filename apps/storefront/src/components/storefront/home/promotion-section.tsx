import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { categoryHref } from "@/lib/category-navigation";

const promotions = [
  {
    href: categoryHref("clothing"),
    image:
      "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=1200&q=85",
    alt: "A thoughtfully styled everyday look",
    eyebrow: "The new season edit",
    title: "A little room to breathe.",
    link: "Explore clothing",
  },
  {
    href: categoryHref("bags"),
    image:
      "https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=1200&q=85",
    alt: "A timeless handbag for everyday use",
    eyebrow: "Little things, big days",
    title: "Good company, on the go.",
    link: "Find your everyday bag",
  },
];

export function PromotionSection() {
  return (
    <section className="mx-auto grid max-w-[1440px] gap-5 px-5 py-16 sm:px-8 sm:py-20 md:grid-cols-2 lg:px-12">
      {promotions.map((promotion) => (
        <Link
          className="group relative flex min-h-[330px] items-end overflow-hidden bg-[#ddd7cb] p-7 text-white sm:min-h-[390px] sm:p-9"
          href={promotion.href}
          key={promotion.href}
        >
          <Image
            src={promotion.image}
            alt={promotion.alt}
            fill
            sizes="(max-width: 768px) 100vw, 50vw"
            className="object-cover transition-transform duration-700 group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#1d211e]/60 to-transparent" />
          <div className="relative">
            <p className="text-[10px] font-medium uppercase tracking-[0.17em] text-white/80">
              {promotion.eyebrow}
            </p>
            <h2 className="mt-3 max-w-[360px] font-[var(--font-heading)] text-4xl leading-tight sm:text-5xl">
              {promotion.title}
            </h2>
            <span className="mt-5 inline-flex items-center gap-2 text-[10px] uppercase tracking-[0.15em]">
              {promotion.link} <ArrowRight size={14} />
            </span>
          </div>
        </Link>
      ))}
    </section>
  );
}
