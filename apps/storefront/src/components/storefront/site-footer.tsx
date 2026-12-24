"use client";

import Link from "next/link";
import Image from "next/image";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { NewsletterSignup } from "@/components/storefront/newsletter-signup";
import { apiGet } from "@/lib/storefront-api";

type FooterLink = { label: string; href: string; hidden?: boolean };
type FooterSettings = {
  brandName: string;
  brandDescription: string;
  logoUrl: string | null;
  quickLinksTitle: string;
  quickLinks: FooterLink[];
  policiesTitle: string;
  policyLinks: FooterLink[];
  newsletterTitle: string;
  newsletterDescription: string;
  paymentNote: string;
  copyright: string;
  bottomText: string;
};

const legalLinks: FooterLink[] = [
  { label: "Privacy policy", href: "/privacy-policy" },
  { label: "Data deletion", href: "/data-deletion" },
];

export function withRequiredLegalLinks(links: FooterLink[]) {
  return [
    ...links,
    ...legalLinks.filter(
      (required) => !links.some((link) => !link.hidden && link.href === required.href),
    ),
  ];
}

function FooterLinks({
  links,
  columns = false,
}: {
  links: FooterLink[];
  columns?: boolean;
}) {
  return (
    <ul className={`mt-6 grid gap-x-8 gap-y-3 ${columns ? "sm:grid-cols-2" : ""}`}>
      {links
        .filter((link) => !link.hidden)
        .map((link, index) => (
        <li key={`${link.href}-${index}`}>
          <Link
            href={link.href}
            target={/^https?:\/\//i.test(link.href) ? "_blank" : undefined}
            rel={/^https?:\/\//i.test(link.href) ? "noreferrer" : undefined}
            className="break-words text-sm text-[#e2d38c] transition-colors hover:text-white hover:underline"
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function SiteFooter() {
  const [footer, setFooter] = useState<FooterSettings | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiGet<FooterSettings>("/footer")
      .then((data) => {
        if (!cancelled) setFooter(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load footer settings:", caught);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <footer className="mt-auto bg-[#07180f] bg-[url('/footer-background.png')] bg-repeat px-5 pt-12 text-[#e2d38c] sm:px-8 sm:pt-16 lg:px-12">
      <div className="mx-auto max-w-[1800px]">
        {footer ? (
          <>
            <div className="grid gap-10 pb-12 sm:grid-cols-2 lg:grid-cols-[1fr_1.7fr_1.1fr_1.4fr]">
              <div className="lg:border-r lg:border-[#b6a35c]/70 lg:pr-8">
                <Link
                  href="/"
                  aria-label={`${footer.brandName} home`}
                  className="inline-flex max-w-[220px] flex-col items-center text-center"
                >
                  {footer.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image data
                    <img
                      src={footer.logoUrl}
                      alt=""
                      className="max-h-32 max-w-full object-contain"
                    />
                  ) : (
                    <Image
                      src="/logo.png"
                      alt=""
                      width={350}
                      height={289}
                      className="h-auto max-h-32 w-auto max-w-full object-contain"
                    />
                  )}
                </Link>
                {footer.brandDescription && (
                  <p className="mt-4 max-w-[260px] text-sm leading-6 text-[#ddce92]">
                    {footer.brandDescription}
                  </p>
                )}
              </div>
              <nav aria-label={footer.quickLinksTitle}>
                <h2 className="font-[var(--font-heading)] text-2xl text-[#f1df9d]">
                  {footer.quickLinksTitle}
                </h2>
                <FooterLinks links={footer.quickLinks} columns />
              </nav>
              <nav aria-label={footer.policiesTitle}>
                <h2 className="font-[var(--font-heading)] text-2xl text-[#f1df9d]">
                  {footer.policiesTitle}
                </h2>
                <FooterLinks links={withRequiredLegalLinks(footer.policyLinks)} />
              </nav>
              <div>
                <h2 className="text-xl text-[#f1df9d] sm:text-2xl">
                  {footer.newsletterTitle}
                </h2>
                {footer.newsletterDescription && (
                  <p className="mt-5 max-w-sm text-sm leading-7 text-[#e2d38c]">
                    {footer.newsletterDescription}
                  </p>
                )}
                <NewsletterSignup variant="footer" />
              </div>
            </div>
            {footer.paymentNote && (
              <div className="border-t border-[#b6a35c]/40 py-6 text-center text-[#e2d38c]">
                <div className="mx-auto flex max-w-[960px] flex-col items-center justify-between gap-5 lg:flex-row lg:gap-0">
                  <div className="flex items-center justify-center gap-3 lg:pr-5">
                    <ShieldCheck size={27} strokeWidth={1.3} className="shrink-0 text-white" aria-hidden="true" />
                    <span className="whitespace-nowrap text-base sm:text-lg">100% Secure Payments</span>
                  </div>
                  <div className="flex justify-center lg:border-x lg:border-[#e2d38c] lg:px-12">
                    <Image
                      src="/payment-badges.png"
                      alt="Visa, Mastercard, Discover, American Express and PayPal"
                      width={271}
                      height={29}
                      className="h-auto max-w-full"
                    />
                  </div>
                  <div className="flex items-center justify-center gap-3 lg:pl-5">
                    <LockKeyhole size={25} strokeWidth={1.3} className="shrink-0 text-white" aria-hidden="true" />
                    <span className="whitespace-nowrap text-base sm:text-lg">256 BIT Encryption</span>
                  </div>
                </div>
                {footer.paymentNote !== "100% Secure Payments" && <p className="mt-4 text-xs">{footer.paymentNote}</p>}
              </div>
            )}
            <div className="flex flex-col justify-between gap-2 border-t border-[#b6a35c]/20 py-5 text-xs text-[#e2d38c] sm:flex-row">
              <p>{footer.copyright}</p>
              {footer.bottomText && <p>{footer.bottomText}</p>}
            </div>
          </>
        ) : error ? (
          <div className="pb-8">
            <p role="alert" className="text-sm">
              Footer settings could not be loaded.
            </p>
            <nav aria-label="Footer navigation" className="mt-4">
              <FooterLinks
                links={[
                  { label: "Shop all", href: "/products" },
                  { label: "New arrivals", href: "/products?sort=new" },
                  { label: "Our story", href: "/about" },
                  { label: "Contact", href: "/contact" },
                  { label: "FAQs", href: "/faq" },
                  { label: "Track an order", href: "/track-order" },
                  { label: "Privacy policy", href: "/privacy" },
                  { label: "Terms & conditions", href: "/terms" },
                  ...legalLinks,
                  {
                    label: "Follow along on Instagram",
                    href: "https://www.instagram.com/",
                  },
                ]}
                columns
              />
            </nav>
          </div>
        ) : (
          <div className="pb-8">
            <p role="status" className="text-sm">Loading footer…</p>
            <nav aria-label="Legal information">
              <FooterLinks links={legalLinks} />
            </nav>
          </div>
        )}
      </div>
    </footer>
  );
}
