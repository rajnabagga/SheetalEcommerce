import Image from "next/image";
import Link from "next/link";
import React from "react";
import type { HomepageAbout } from "@sheetal/types";
import { apiGet } from "@/lib/storefront-api";

export async function AboutSbsSection() {
  let content: HomepageAbout;
  try {
    content = await apiGet<HomepageAbout>("/text-pages/homepage-about");
  } catch (error) {
    console.error("Could not load homepage About Us content:", error);
    return (
      <p role="alert" className="px-5 py-12 text-center text-sm text-rose-700">
        About Us could not be loaded. Please try again later.
      </p>
    );
  }
  return <AboutSbsContent content={content} />;
}

export function AboutSbsContent({ content }: { content: HomepageAbout }) {
  return (
    <section
      aria-labelledby="about-sbs-heading"
      className="bg-[#fafafa] px-5 py-14 sm:px-10 lg:py-16"
    >
      <div className="mx-auto grid max-w-[1440px] items-center gap-10 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-6">
        <div className="min-w-0 break-words text-center text-[#8a5a14]">
          <div className="flex items-center justify-center gap-4">
            <span aria-hidden="true" className="hidden h-px w-14 bg-current sm:block" />
            <h2
              id="about-sbs-heading"
              className="min-w-0 font-[var(--font-heading)] text-4xl tracking-tight sm:text-5xl"
            >
              {content.heading}
            </h2>
            <span aria-hidden="true" className="hidden h-px w-14 bg-current sm:block" />
          </div>
          {content.subtitle && (
            <p className="mt-3 font-[var(--font-heading)] text-xl sm:text-2xl">
              {content.subtitle}
            </p>
          )}
        </div>

        <Image
          src={content.image.src}
          alt={content.image.alt}
          width={610}
          height={612}
          sizes="(max-width: 1024px) 80vw, 460px"
          className="mx-auto h-auto w-full max-w-[420px] lg:max-w-[460px]"
        />

        <div className="flex min-w-0 flex-col items-center gap-8 break-words text-center lg:items-end lg:text-right">
          <p className="max-w-[560px] whitespace-pre-line text-base leading-9 text-[#1b1b1b] xl:text-lg xl:leading-10">
            {content.description}
          </p>
          <Link href="/pages/about-us" className="home-action">
            {content.buttonLabel}
          </Link>
        </div>
      </div>
    </section>
  );
}
