export type ProductCategory = "Clothing" | "Bags" | "Accessories";

export type Product = {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  compareAtPrice?: number;
  color: string;
  image: string;
  imageAlt: string;
  rating: number;
  reviewCount: number;
  tag?: string;
  isNew?: boolean;
  isBestSeller?: boolean;
};

export const formatPrice = (price: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(price);
