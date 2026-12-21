"use client";

import Link from "next/link";
import { AboutTextPage } from "@/components/storefront/about-text-page";
import { PageIntro } from "@/components/storefront/page-intro";
import { TextPageBody, useTextPage } from "@/components/storefront/managed-text";

export function TextPageView({ slug }: { slug: string }) {
  const state = useTextPage(slug);
  const title = state.status === "ready" ? state.page.title : "";
  if (state.status === "ready" && slug === "about-us" && state.page.aboutLayout) {
    return <AboutTextPage title={title} contentHtml={state.page.contentHtml} layout={state.page.aboutLayout} />;
  }
  return (
    <div className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      {state.status === "loading" && (
        <p role="status" className="text-sm text-[#77776f]">
          Loading…
        </p>
      )}
      {state.status === "ready" && (
        <>
          <PageIntro title={title} breadcrumbs={[{ label: title }]} />
          <div className="mt-7">
            <TextPageBody html={state.page.contentHtml} />
          </div>
          <p className="mt-8 text-xs text-[#85857d]">
            Last updated: {new Date(state.page.updatedAt).toLocaleDateString()}
          </p>
        </>
      )}
      {(state.status === "missing" || state.status === "error") && (
        <div role={state.status === "error" ? "alert" : undefined}>
          <h1 className="text-2xl font-semibold text-[#35483a]">
            {state.status === "missing" ? "Page not found" : "Page unavailable"}
          </h1>
          <p className="mt-2 text-sm text-[#77776f]">
            {state.status === "missing"
              ? "This page does not exist or is no longer published."
              : "We could not load this page. Please try again shortly."}
          </p>
          <Link href="/" className="mt-4 inline-block text-sm underline">
            Back to home
          </Link>
        </div>
      )}
    </div>
  );
}
