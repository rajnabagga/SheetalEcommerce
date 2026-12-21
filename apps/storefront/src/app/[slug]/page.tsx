import { CategoryLanding } from "@/components/storefront/category-landing";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { apiBaseUrl } from "@/lib/api-base-url";

const loadCategory = cache(async (slug: string) => {
  const response = await fetch(`${apiBaseUrl}/categories/${encodeURIComponent(slug)}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Category request failed (${response.status}).`);
  const envelope: {
    data: {
      name: string;
      seoTitle: string | null;
      seoDescription: string | null;
      description: string | null;
    };
  } = await response.json();
  if (!envelope.data) throw new Error("The commerce service returned an invalid category.");
  return envelope.data;
});

type CategoryPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = await loadCategory(slug);
  if (!category) return {};
  return {
    title: category.seoTitle || `${category.name} | Sheetal`,
    description: category.seoDescription || category.description || undefined,
  };
}

export default async function CategoryPage({
  params,
  searchParams,
}: CategoryPageProps) {
  const { slug } = await params;
  if (!(await loadCategory(slug))) notFound();
  const query = await searchParams;
  const tag = typeof query.tag === "string" ? query.tag : undefined;
  return <CategoryLanding key={slug} slug={slug} tag={tag} />;
}
