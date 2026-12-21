import type { Metadata } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import { CartHydrator } from "@/components/storefront/cart-hydrator";
import { BookAppointment } from "@/components/storefront/book-appointment";
import { BackToTop } from "@/components/storefront/back-to-top";
import { SiteFooter } from "@/components/storefront/site-footer";
import { StorefrontHeader } from "@/components/storefront/storefront-header";
import "./globals.css";

const montserrat = localFont({
  src: [
    { path: "./fonts/Montserrat-Variable.ttf", weight: "100 900", style: "normal" },
    { path: "./fonts/Montserrat-Italic-Variable.ttf", weight: "100 900", style: "italic" },
  ],
  variable: "--font-montserrat",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.ttf",
  weight: "100 900",
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sheetal — Made for the way you move",
  description:
    "Considered essentials for everyday living. Discover the latest collection from Sheetal.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await headers();

  return (
    <html
      lang="en"
      className={`${montserrat.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <CartHydrator />
        <StorefrontHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
        <BookAppointment />
        <BackToTop />
      </body>
    </html>
  );
}
