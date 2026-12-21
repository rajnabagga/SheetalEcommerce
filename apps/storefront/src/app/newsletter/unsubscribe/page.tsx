import type { Metadata } from "next";
import { NewsletterAction } from "@/components/storefront/newsletter-action";

export const metadata: Metadata = {
  title: "Unsubscribe from newsletter",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function UnsubscribeNewsletterPage() {
  return <NewsletterAction action="unsubscribe" />;
}
