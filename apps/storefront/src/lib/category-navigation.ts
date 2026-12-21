import { storefrontCategoryPath } from "@sheetal/shared";

export type NavigationCategory = {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  tags: { id: string; groupName: string; label: string }[];
};

export function categoryHref(slug: string) {
  return storefrontCategoryPath(slug);
}

export function categoryTagHref(slug: string, tagId: string) {
  return `${categoryHref(slug)}?tag=${encodeURIComponent(tagId)}`;
}

export function visibleCategoryCount(widths: number[], available: number, moreWidth: number) {
  if (widths.reduce((sum, width) => sum + width, 0) <= available) return widths.length;
  let used = moreWidth;
  let count = 0;
  for (const width of widths) {
    if (used + width > available) break;
    used += width;
    count++;
  }
  return count;
}

