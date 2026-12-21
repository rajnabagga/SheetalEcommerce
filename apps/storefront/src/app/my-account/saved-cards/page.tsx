import Link from "next/link";
import { AccountPageTitle } from "@/components/storefront/account-page-title";

export default function SavedCardsPage() {
  return (
    <div>
      <AccountPageTitle>Saved Cards</AccountPageTitle>
      <div className="mt-8 border border-[#e5e2da] bg-white p-6 sm:p-8">
        <h3 className="text-lg font-semibold">No saved cards</h3>
        <p className="mt-2 max-w-xl text-sm leading-6 text-[#6b7280]">
          Sheetal does not store card details. Card payments are processed securely by
          our payment provider at checkout, and you can also choose Cash on Delivery.
        </p>
        <Link
          href="/products"
          className="mt-5 inline-block border border-[#35483a] px-5 py-3 text-sm"
        >
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
