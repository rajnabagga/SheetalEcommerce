import type { Metadata } from "next";
import { headers } from "next/headers";
import { AdminShell } from "@/components/admin/admin-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Sheetal Admin",
    template: "%s | Sheetal Admin",
  },
  description: "Store operations and analytics for Sheetal.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await headers();

  return (
    <html lang="en">
      <body>
        <AdminShell>{children}</AdminShell>
      </body>
    </html>
  );
}
