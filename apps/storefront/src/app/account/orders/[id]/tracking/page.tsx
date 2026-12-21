import { redirect } from "next/navigation";

export default async function LegacyOrderTrackingPage({
  params,
}: PageProps<"/account/orders/[id]/tracking">) {
  const { id } = await params;
  redirect(`/my-account/orders/${encodeURIComponent(id)}/tracking`);
}
