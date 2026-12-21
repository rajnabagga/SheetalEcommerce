import { PageIntro } from "@/components/storefront/page-intro";
import { WishlistPage } from "@/components/storefront/wishlist-page";

export default function WishlistRoute() {
  return (
    <div className="mx-auto max-w-[1320px] px-5 py-10 sm:px-8 sm:py-14 lg:px-12 lg:py-16">
      <PageIntro
        eyebrow="Saved for later"
        title="Your good things."
        description="The pieces you’ve had your eye on, all in one place."
        breadcrumbs={[{ label: "Wishlist" }]}
      />
      <div className="mt-9">
        <WishlistPage />
      </div>
    </div>
  );
}
