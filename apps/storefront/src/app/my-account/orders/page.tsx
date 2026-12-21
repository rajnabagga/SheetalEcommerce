import { AccountPageTitle } from "@/components/storefront/account-page-title";
import { OrdersAndReturns } from "@/components/storefront/orders-and-returns";

export default function MyAccountOrdersPage() {
  return (
    <div className="space-y-6">
      <AccountPageTitle>Orders &amp; Returns</AccountPageTitle>
      <OrdersAndReturns />
    </div>
  );
}
