import type { Metadata } from "next";
import { NewsletterAction } from "@/components/storefront/newsletter-action";

export const metadata: Metadata = {
  title: "Confirm newsletter subscription",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ConfirmNewsletterPage() {
  return <NewsletterAction action="confirm" />;
}
