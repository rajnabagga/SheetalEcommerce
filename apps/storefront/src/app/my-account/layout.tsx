import type { Metadata } from "next";
import { AccountShell } from "@/components/storefront/account-shell";

export const metadata: Metadata = { title: "My account | Sheetal" };

export default function MyAccountLayout({ children }: { children: React.ReactNode }) {
  return <AccountShell>{children}</AccountShell>;
}
