import { PageIntro } from "@/components/storefront/page-intro";
import { OrderTrackingForm } from "@/components/storefront/order-tracking-form";

export default function TrackOrderPage() {
  return (
    <div className="mx-auto max-w-[1000px] px-5 py-10 text-center sm:px-8 sm:py-16">
      <PageIntro
        align="center"
        eyebrow="A little update"
        title="Where’s your order?"
        description="Enter your order number and we’ll help you find its way."
        breadcrumbs={[{ label: "Track an order" }]}
      />
      <div className="mt-8">
        <OrderTrackingForm />
      </div>
    </div>
  );
}
