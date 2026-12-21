import { OrderDetail } from "@/components/storefront/order-detail";

export default async function OrderTrackingPage({
  params,
}: PageProps<"/my-account/orders/[id]/tracking">) {
  const { id } = await params;
  return <OrderDetail orderNumber={id} tracking />;
}
