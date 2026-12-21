import { CartPage } from "@/components/storefront/cart-page";
import { CheckoutHeader } from "@/components/storefront/checkout-header";

export default function CartRoute() {
  return (
    <>
      <CheckoutHeader step="bag" />
      <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8 sm:py-14">
        <CartPage />
      </div>
    </>
  );
}
