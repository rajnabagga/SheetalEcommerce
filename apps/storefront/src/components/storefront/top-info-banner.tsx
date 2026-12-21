"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { apiGet } from "@/lib/storefront-api";

type TopInfoBannerSettings = {
  enabled: boolean;
  message: string;
  linkLabel: string;
  linkHref: string;
};

const bannerClass =
  "flex min-h-[27px] flex-wrap items-center justify-center gap-x-1 bg-[#f7c343] px-4 py-1 text-center text-xs text-[#172a1f] sm:text-sm";

export function TopInfoBannerContent({ banner }: { banner: TopInfoBannerSettings }) {
  if (!banner.enabled) return null;

  return (
    <div className={bannerClass}>
      <span>{banner.message}</span>
      <Link className="font-medium underline underline-offset-2" href={banner.linkHref}>
        {banner.linkLabel}
      </Link>
    </div>
  );
}

export function TopInfoBanner() {
  const [banner, setBanner] = useState<TopInfoBannerSettings | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiGet<TopInfoBannerSettings>("/top-info-banner")
      .then((data) => {
        if (!cancelled) setBanner(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load top info banner:", caught);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (banner) return <TopInfoBannerContent banner={banner} />;
  if (error) return <div role="alert" className={bannerClass}>Announcement unavailable.</div>;
  return <div role="status" className={bannerClass}><span className="sr-only">Loading announcement…</span></div>;
}
