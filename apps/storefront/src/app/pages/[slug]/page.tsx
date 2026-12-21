import { TextPageView } from "@/components/storefront/text-page-view";

export default async function TextPageRoute({ params }: PageProps<"/pages/[slug]">) {
  const { slug } = await params;
  return <TextPageView slug={slug} />;
}
