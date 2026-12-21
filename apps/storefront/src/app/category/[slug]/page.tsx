import { isReservedCategorySlug, storefrontCategoryPath } from "@sheetal/shared";
import { permanentRedirect } from "next/navigation";
import CategoryPage, { generateMetadata } from "../../[slug]/page";

export { generateMetadata };

export default async function LegacyCategoryPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await props.params;
  if (isReservedCategorySlug(slug)) return CategoryPage(props);

  const query = await props.searchParams;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") search.append(key, value);
    else if (Array.isArray(value)) value.forEach((item) => search.append(key, item));
  }
  const suffix = search.toString();
  permanentRedirect(`${storefrontCategoryPath(slug)}${suffix ? `?${suffix}` : ""}`);
}
