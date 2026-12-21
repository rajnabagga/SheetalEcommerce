import { AccountAddresses } from "@/components/storefront/account-addresses";
import { AccountPageTitle } from "@/components/storefront/account-page-title";

export default function AddressesPage() {
  return (
    <div className="space-y-8">
      <AccountPageTitle>Addresses</AccountPageTitle>
      <AccountAddresses />
    </div>
  );
}
