"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { AboutPageLayout } from "@sheetal/types";
import { apiGet, StorefrontApiError } from "@/lib/storefront-api";

export type TextPageData = {
  slug: string;
  title: string;
  contentHtml: string;
  updatedAt: string;
  aboutLayout?: AboutPageLayout;
};

type State =
  | { status: "loading" }
  | { status: "ready"; page: TextPageData }
  | { status: "missing" }
  | { status: "error" };

export function useTextPage(slug: string): State {
  const [result, setResult] = useState<{ slug: string; state: State } | null>(null);
  useEffect(() => {
    let active = true;
    apiGet<TextPageData>(`/text-pages/slug/${encodeURIComponent(slug)}`)
      .then((page) => {
        if (active) setResult({ slug, state: { status: "ready", page } });
      })
      .catch((caught: unknown) => {
        const missing = caught instanceof StorefrontApiError && caught.status === 404;
        if (active)
          setResult({ slug, state: { status: missing ? "missing" : "error" } });
      });
    return () => {
      active = false;
    };
  }, [slug]);
  return result?.slug === slug ? result.state : { status: "loading" };
}

// Content is sanitised by the API against an allow-list before it is stored.
export function TextPageBody({ html }: { html: string }) {
  return (
    <div
      className="text-sm leading-7 text-[#555] [&_img]:my-4 [&_img]:h-auto [&_img]:max-w-full [&_a]:text-[#35483a] [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_h2]:mb-2 [&_h2]:mt-7 [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:text-[#35483a] [&_h3]:mb-1 [&_h3]:mt-5 [&_h3]:text-lg [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-6"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// Shows the admin-managed page for `slug`, or `fallback` when none is published.
export function ManagedText({
  slug,
  fallback,
  heading,
}: {
  slug: string;
  fallback: ReactNode;
  heading?: (title: string) => ReactNode;
}) {
  const state = useTextPage(slug);
  if (state.status === "loading") {
    return (
      <p role="status" className="mt-7 text-sm text-[#77776f]">
        Loading…
      </p>
    );
  }
  if (state.status !== "ready") return <>{fallback}</>;
  return (
    <>
      {heading?.(state.page.title)}
      <TextPageBody html={state.page.contentHtml} />
      <p className="mt-8 text-xs text-[#85857d]">
        Last updated: {new Date(state.page.updatedAt).toLocaleDateString()}
      </p>
    </>
  );
}
