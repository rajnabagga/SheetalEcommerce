import Link from "next/link";

export function PageIntro({
  eyebrow,
  title,
  description,
  breadcrumbs = [],
  align = "left",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  breadcrumbs?: { label: string; href?: string }[];
  align?: "left" | "center";
}) {
  return (
    <div className={align === "center" ? "text-center" : ""}>
      {breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-7">
          <ol className="flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.12em] text-[#898980]">
            <li>
              <Link className="hover:text-[#35483a]" href="/">
                Home
              </Link>
            </li>
            {breadcrumbs.map((item, index) => (
              <li className="flex items-center gap-2" key={`${item.label}-${index}`}>
                <span aria-hidden="true">/</span>
                {item.href ? (
                  <Link className="hover:text-[#35483a]" href={item.href}>
                    {item.label}
                  </Link>
                ) : (
                  <span className="text-[#55574f]" aria-current="page">
                    {item.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      {eyebrow && (
        <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.2em] text-[#9a765c]">
          {eyebrow}
        </p>
      )}
      {title && (
        <h1 className="font-[var(--font-heading)] text-4xl leading-tight tracking-[-0.045em] text-[#35483a] sm:text-5xl lg:text-[58px]">
          {title}
        </h1>
      )}
      {description && (
        <p
          className={`mt-4 max-w-[650px] text-sm leading-7 text-[#77776f] ${
            align === "center" ? "mx-auto" : ""
          }`}
        >
          {description}
        </p>
      )}
    </div>
  );
}
