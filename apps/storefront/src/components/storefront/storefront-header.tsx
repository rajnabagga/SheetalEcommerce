"use client";

import { usePathname } from "next/navigation";
import { SiteHeader } from "./site-header";
import { TopInfoBanner } from "./top-info-banner";

export function StorefrontHeader() {
  const pathname = usePathname();
  if (
    pathname === "/cart" ||
    pathname === "/checkout"
  )
    return null;
  return (
    <>
      <TopInfoBanner />
      <SiteHeader />
    </>
  );
}
