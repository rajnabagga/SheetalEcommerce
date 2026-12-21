import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function SectionHeading({
  eyebrow,
  title,
  description,
  link,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  link?: { label: string; href: string };
}) {
  return (
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        {eyebrow && (
          <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.2em] text-[#9a765c]">
            {eyebrow}
          </p>
        )}
        <h2 className="font-[var(--font-heading)] text-3xl tracking-[-0.035em] text-[#35483a] sm:text-4xl lg:text-[44px]">
          {title}
        </h2>
        {description && (
          <p className="mt-3 text-sm leading-6 text-[#77776f]">{description}</p>
        )}
      </div>
      {link && (
        <Link
          className="inline-flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[#4c5549] transition-colors hover:text-[#a36e4d]"
          href={link.href}
        >
          {link.label} <ArrowRight size={14} />
        </Link>
      )}
    </div>
  );
}
