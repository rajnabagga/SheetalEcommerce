import type { CatalogProduct } from "./catalog-product";

export function productColorImages(
  productImages: CatalogProduct["images"],
  color: string,
) {
  const normalizedColor = color.trim().toLowerCase();
  return productImages
    .filter((image) => image.color?.trim().toLowerCase() === normalizedColor)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
}

export function productGalleryImages(
  productImages: CatalogProduct["images"],
  selectedColor?: string,
) {
  const all = [...productImages].sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary),
  );
  const general = all.filter((image) => !image.color);
  if (!selectedColor) return general.length ? general : all;
  const matching = productColorImages(all, selectedColor);
  return matching.length ? matching : general;
}

export function productColorVideos(
  videos: CatalogProduct["videos"],
  selectedColor?: string,
) {
  if (!selectedColor) return [];
  const color = selectedColor.trim().toLowerCase();
  return videos.filter((video) => video.color.trim().toLowerCase() === color);
}
