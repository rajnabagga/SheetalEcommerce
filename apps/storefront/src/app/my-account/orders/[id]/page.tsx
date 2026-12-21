import { OrderDetail } from "@/components/storefront/order-detail";

export default async function OrderDetailsPage({
  params,
}: PageProps<"/my-account/orders/[id]">) {
  const { id } = await params;
  return <OrderDetail orderNumber={id} />;
}
