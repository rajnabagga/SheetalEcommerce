import { redirect } from "next/navigation";

export default async function LegacyOrderDetailsPage({
  params,
}: PageProps<"/account/orders/[id]">) {
  const { id } = await params;
  redirect(`/my-account/orders/${encodeURIComponent(id)}`);
}
