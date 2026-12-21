import { MapPin, Package, Heart, CreditCard } from "lucide-react";
import Link from "next/link";
import { AccountPageTitle } from "@/components/storefront/account-page-title";

const cards = [
  {
    title: "Orders",
    text: "Check your order status",
    href: "/my-account/orders",
    Icon: Package,
  },
  {
    title: "Wishlist",
    text: "All product collections",
    href: "/wishlist",
    Icon: Heart,
  },
  {
    title: "Saved Cards",
    text: "Save your cards for faster checkout",
    href: "/my-account/saved-cards",
    Icon: CreditCard,
  },
  {
    title: "Address",
    text: "Save addresses for a hassle free checkout",
    href: "/my-account/addresses",
    Icon: MapPin,
  },
];

export default function MyAccountOverviewPage() {
  return (
    <div>
      <AccountPageTitle>Dashboard</AccountPageTitle>
      <div className="mt-8 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ title, text, href, Icon }) => (
          <Link
            key={title}
            href={href}
            className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded border border-[#e5e2da] bg-[#fafafa] p-6 text-center transition-colors hover:border-[#a67c00]"
          >
            <Icon
              aria-hidden="true"
              className="mb-3 size-11 text-[#333]"
              strokeWidth={1.5}
            />
            <span className="font-semibold uppercase tracking-wide text-[#111]">
              {title}
            </span>
            <span className="max-w-[220px] text-sm text-[#6b7280]">{text}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
