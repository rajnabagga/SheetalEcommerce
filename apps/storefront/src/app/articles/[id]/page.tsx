import { ArticleDetail } from "@/components/storefront/home/articles";

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ArticleDetail id={id} />;
}
