"use client";

export type CategoryDetails = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  bannerHeadline: string | null;
  desktopBannerUrl: string | null;
  mobileBannerUrl: string | null;
  tags: { id: string; groupName: string; label: string }[];
};

export function CategoryBanner({ category }: { category: CategoryDetails }) {
  const image = category.desktopBannerUrl ?? category.mobileBannerUrl;
  if (!image) return null;
  return (
    <div className="relative h-[calc(100svh-95px)] min-h-[320px] w-full overflow-hidden bg-[#eeeae2]">
      <picture className="block h-full">
        {category.mobileBannerUrl && (
          <source media="(max-width: 639px)" srcSet={category.mobileBannerUrl} />
        )}
        <img src={image} alt="" className="h-full w-full object-cover" />
      </picture>
      {category.bannerHeadline && (
        <p className="absolute inset-x-0 bottom-0 bg-black/50 px-5 py-4 font-[var(--font-heading)] text-2xl text-white sm:text-4xl">
          {category.bannerHeadline}
        </p>
      )}
    </div>
  );
}
